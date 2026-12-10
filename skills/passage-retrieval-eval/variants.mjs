import {readFile} from 'node:fs/promises';

const release = new URL('../passage-search/index.mjs', import.meta.url);
const lexicalFunction = String.raw`
function relationScore(terms, title, text, idf) {
    const name = tokenize(title);
    const query = new Set(terms);
    const titlePhrase = name.length && (' ' + terms.join(' ') + ' ').includes(' ' + name.join(' ') + ' ');
    const weight = word => idf.get(word) ?? 1;
    const titleBonus = titlePhrase ? Math.min(12, 1.4 * name.reduce((sum, word) => sum + weight(word), 0)) : 0;
    const relation = [...query].filter(word => !name.includes(word));
    if (relation.length < 2) return titleBonus;
    const total = relation.reduce((sum, word) => sum + weight(word), 0);
    let greatest = 0;
    // The lead can support a relation in a sentence subsequent to the name.
    // Distinct terms together count more than repetition across the article.
    for (const sentence of text.split(/[.!?;]+\s+/u)) {
        const words = new Set(tokenize(sentence));
        let matched = 0;
        let hits = 0;
        for (const term of relation) {
            if (words.has(term)) {
                hits++;
                matched += weight(term);
            }
        }
        if (hits >= 2) greatest = Math.max(greatest, Math.sqrt(matched) * matched / total);
    }
    return titleBonus + 3 * greatest;
}
`;
const focusFunction = String.raw`
function mainQuestion(query) {
    const marker = /\s+(?:rather than|instead of|as opposed to|unlike)\s+/iu.exec(query);
    const first = marker && query.slice(0, marker.index).trim();
    // A trailing contrast names an alternative. Keep the whole question if
    // a following comma or clause could continue the main request.
    return first && tokenize(first).length >= 3 && !/[,;.!?]\s*\S/u.test(query.slice(marker.index).replace(/[.!?]$/u, ''))
        ? first : query;
}
`;
function replaceOnce(source, literal, replacement) {
    if (source.split(literal).length !== 2) throw Error('Expected one release scoring site for ' + literal);
    return source.replace(literal, replacement);
}

// Evaluate a small patch against the existing retrieval engine without copying
// its implementation or exposing the probe texts to production search.
export async function loadVariant(name) {
    if (!['release', 'relation', 'focus', 'both', 'phrases', 'saturation'].includes(name)) throw Error('Unknown comparison ' + name);
    if (name === 'release') return (await import(release)).createPassageSearch;
    let source = await readFile(release, 'utf8');
    if (name === 'focus' || name === 'both') {
        source = focusFunction + source;
        source = replaceOnce(source, 'const queryTerms = tokenize(query)', 'const queryTerms = tokenize(mainQuestion(query))');
    }
    if (name === 'relation' || name === 'both') {
        source = lexicalFunction + source;
        source = replaceOnce(source, '+ phraseScore(queryTerms.slice(0, 12), title, text, idf)',
            '+ relationScore(queryTerms.slice(0, 12), title, text, idf)');
    }
    if (name === 'phrases' || name === 'saturation') {
        source = focusFunction + source;
        source = replaceOnce(source, 'const queryTerms = tokenize(query)', 'const queryTerms = tokenize(mainQuestion(query))');
        source = replaceOnce(source,
            'Math.min(idf.get(terms[index - 1]) ?? 1, idf.get(terms[index]) ?? 1)',
            'Math.sqrt((idf.get(terms[index - 1]) ?? 1) * (idf.get(terms[index]) ?? 1))');
        source = replaceOnce(source, 'score += 0.65 * weight', 'score += 1.8 * weight');
    }
    if (name === 'saturation') {
        source = replaceOnce(source, 'Math.log1p(evidence % 8)', 'Math.min(1.1, Math.log1p(evidence % 8))');
        source = replaceOnce(source, '(candidate.hits / terms.length) ** 0.85', '(candidate.hits / terms.length) ** 1.15');
    }
    return (await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))).createPassageSearch;
}
