"""After freezing predictions, evaluate local WikiSQL dev reference SQL and native response values."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import sqlite3
import unicodedata

AGG = ['', 'MAX', 'MIN', 'COUNT', 'SUM', 'AVG']
OPS = ['=', '>', '<']
PINNED = {
    'dev.jsonl': '61a857df71dc3c72185d57b3ea9b6df906e8a55fa78daa590edb87fc42871b7c',
    'dev.db': 'c3685e41f2de9d17b3c643b285e1aec13eeeeb3dd04189085636c1d637d0978f',
}
KINDS = ['exact', 'existing', 'learned', 'topShadow']


def scalar(value):
    if isinstance(value, str):
        return unicodedata.normalize('NFC', value).strip().lower()
    if isinstance(value, list):
        return tuple(scalar(item) for item in value)
    return value


def real(value):
    if not isinstance(value, str):
        return value
    try:
        return float(value.replace(',', ''))
    except ValueError:
        matches = re.findall(r'[-+]?\d*\.\d+|\d+', value)
        if not matches:
            raise ValueError('No numeric reference literal')
        return float(matches[0])


def execute(database, row):
    sql = row['sql']
    id_ = row['table_id']
    if not re.fullmatch(r'[A-Za-z0-9-]+', id_):
        raise ValueError('Invalid table identity')
    source = 'table_' + id_.replace('-', '_')
    schema = {name: type_.lower() for _, name, type_, *_ in database.execute(f'PRAGMA table_info({source})')}
    wanted = f'col{int(sql["sel"])}'
    if wanted not in schema:
        raise ValueError('Invalid requested SQLite column')
    agg = AGG[sql['agg']]
    projection = f'{agg}({wanted})' if agg else wanted
    conditions, arguments, normalized = [], {}, []
    for index, op, raw in sql['conds']:
        col = f'col{int(index)}'
        if col not in schema or op not in range(len(OPS)):
            raise ValueError('Unknown SQL reference operation')
        value = raw.lower() if isinstance(raw, str) else raw
        if schema[col] == 'real':
            value = real(value)
        conditions.append(f'{col} {OPS[op]} :{col}')
        # The official evaluator keys parameters by column.
        arguments[col] = value
        normalized.append((index, scalar(value)))
    where = ' WHERE ' + ' AND '.join(conditions) if conditions else ''
    values = [item[0] for item in database.execute(f'SELECT {projection} FROM {source}{where}', arguments)]
    return values, normalized


def plan_match(candidate, label, normalized):
    if not candidate or label['agg'] not in (0, 3) or len(label['conds']) > 1 or any(c[1] != 0 for c in label['conds']):
        return False
    target = None if label['agg'] == 3 else label['sel']
    filter_ = candidate['filter']
    return (candidate['op'] == ('count' if label['agg'] == 3 else 'list') and candidate['select'] == target
            and (bool(filter_) == bool(normalized)) and
            (not filter_ or (filter_[0], scalar(filter_[1])) == normalized[0]))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('data', type=Path)
    parser.add_argument('predictions', type=Path)
    args = parser.parse_args()
    for name, expected in PINNED.items():
        if hashlib.sha256((args.data / name).read_bytes()).hexdigest() != expected:
            raise ValueError(f'Changed original WikiSQL file {name}')
    source = [json.loads(line) for line in (args.data / 'dev.jsonl').open()]
    database = sqlite3.connect((args.data / 'dev.db').resolve().as_uri() + '?mode=ro&immutable=1', uri=True)
    predictions = json.loads(args.predictions.read_text())
    if len(predictions) != 320 or len({p['tableId'] for p in predictions}) != 320:
        raise ValueError('Incomplete independent dev panel')
    families, comparisons, constraints, reasons = Counter(), Counter(), Counter(), Counter()
    arm = {kind: Counter() for kind in KINDS}
    control = Counter()
    for prediction in predictions:
        row = source[prediction['index']]
        if row['table_id'] != prediction['tableId']:
            raise ValueError('Mismatched dev row')
        sql = row['sql']
        families[AGG[sql['agg']] or 'projection'] += 1
        constraints[len(sql['conds'])] += 1
        comparisons.update(OPS[c[1]] if c[1] in range(len(OPS)) else 'unknown' for c in sql['conds'])
        reasons[prediction.get('reason', 'candidate-pool')] += 1
        control['tableRepresentable'] += bool(prediction['readable'])
        limited_family = sql['agg'] in (0, 3) and len(sql['conds']) <= 1 and all(c[1] == 0 for c in sql['conds'])
        control['boundedSqlFamily'] += limited_family
        control['boundedRepresentable'] += limited_family and prediction['readable']
        try:
            expected, normalized = execute(database, row)
        except (ValueError, sqlite3.Error):
            control['referenceExecutionError'] += 1
            continue
        top_match = plan_match(prediction.get('top'), sql, normalized)
        control['topPlanCorrect'] += top_match
        control['targetInPool'] += any(plan_match(plan, sql, normalized) for plan in prediction.get('candidates', []))
        if prediction.get('promoted'):
            control['promoted'] += 1
            control['promotedPlanCorrect'] += top_match
        for kind in KINDS:
            result = prediction.get(kind)
            if result is None:
                arm[kind]['abstained'] += 1
                continue
            status = result['status']
            arm[kind][status] += 1
            if status != 'verified':
                continue
            exact = Counter(map(scalar, result['values'])) == Counter(map(scalar, expected))
            arm[kind]['exactAnswer'] += exact
            arm[kind]['wrongAnswer'] += not exact
            arm[kind]['offScopeSqlFamily'] += not limited_family
            if kind in ('topShadow','learned'):
                arm[kind]['verifiedExactPlan'] += top_match
                arm[kind]['correctAnswerDifferentPlan'] += exact and not top_match
    print(json.dumps({
        'rows': len(predictions), 'operatorFamilies': families, 'filterComparisons': comparisons,
        'conditions': constraints, 'candidateDispositions': reasons, 'acquisition': control,
        'arms': {name: dict(counts,
            answerPrecision=counts['exactAnswer']/counts['verified'] if counts['verified'] else None,
            answerCoverage=counts['verified']/len(predictions),
            exactAnswerYield=counts['exactAnswer']/len(predictions)) for name, counts in arm.items()}
    }, indent=2))


if __name__ == '__main__':
    main()
