import {loadCatalog} from '../../lib/contracts.mjs';
import {parseSop, serializeCircuit, validateWires} from '../../lib/sop.mjs';

const fields = entries => Object.fromEntries(entries.map(([name,type,required=true]) => [name,{type,required}]));
export const routingSchemas = {
    'routing.need':{fields:fields([['tool','string'],['role','string'],['intent','ref']])},
    'routing.intent':{fields:fields([['name','string'],['description','string']])},
    'routing.effect':{fields:fields([['intent','ref'],['tool','string'],['cost','number'],['after','ref',false],['fallback','boolean',false]])},
};
const ref = id => ({$ref:id});
const variable = name => ({$var:name});
const record = (id,type,values) => ({id:ref(id),type,...values});
const token = name => /^[a-z][a-z0-9.-]{0,79}$/u.test(name);

/** Lower skill-supplied roles to native goal intent, provider and observation declarations. */
export function installIntentRoles(compiled, source) {
    if (typeof source !== 'string' || source.length > 65_536) throw new TypeError('Expected bounded role policy');
    const declarations = parseSop(source).wires;
    for (const row of declarations) {
        // Previously shipped catalogs used a hyphenated slot unavailable in the upstream schema.
        if (row.type === 'routing.effect' && Object.hasOwn(row,'continue-miss') && !Object.hasOwn(row,'fallback')) {
            row.fallback = row['continue-miss'];
            delete row['continue-miss'];
        }
    }
    const errors = validateWires(declarations,routingSchemas);
    if (errors.length || declarations.length > 64) throw Error('Invalid role declarations ' + errors.join(' · '));
    const catalog = parseSop(compiled.catalogText).wires, bindings = parseSop(compiled.bindingText).wires;
    const intents = new Map(), named = new Set(), providers = new Set();
    const native = (id,type,values) => catalog.push(record('role_'+id,type,values));
    const binding = (id,type,values) => bindings.push(record('role_'+id,type,values));
    native('receipt','fact.spec',{concept:'intent-result',mode:'receipt'});
    for (const [role,datatype] of [['intent','string'],['tool','string'],['input','Record'],['value','Record']])
        native('slot_'+role,'fact.slot',{fact:ref('role_receipt'),role,datatype,required:true});
    for (const row of declarations.filter(row => row.type === 'routing.intent')) {
        if (!token(row.name) || named.has(row.name) || catalog.some(candidate => candidate.type==='goal.intent' && candidate.concept===row.name))
            throw Error('Invalid or conflicting intent name ' + row.name);
        named.add(row.name);
        const id = row.id.$ref;
        intents.set(id,row);
        native(id+'_intent','goal.intent',{concept:row.name,description:row.description});
        native(id+'_target','kb.pattern',{concept:'intent-result',intent:row.name,input:variable('theme')});
        native(id+'_want','goal.want',{intent:ref('role_'+id+'_intent'),order:1,pattern:ref('role_'+id+'_target')});
    }
    for (const row of declarations.filter(row => row.type === 'routing.effect')) {
        const intent = intents.get(row.intent.$ref), id=row.id.$ref;
        const tool = catalog.find(native => native.type==='tool.spec' && native.name===row.tool);
        if (!intent || !tool || !['pure','read'].includes(tool.kind) || providers.has(row.tool) ||
            !Number.isSafeInteger(row.cost) || row.cost < 1 || row.cost > 100)
            throw Error('Invalid or unsafe intent provider ' + row.tool);
        const outcome = catalog.find(native => native.type==='tool.outcome' && native.tool.$ref===tool.id.$ref && native.name==='ok');
        const mapper = bindings.find(binding => binding.type==='binding.spec' && binding.tool===row.tool);
        const ok = bindings.find(native => native.type==='binding.outcome' && native.binding.$ref===mapper?.id.$ref && native.name==='ok');
        if (outcome?.action !== 'continue' || !ok) throw Error('Provider has no complete native success: ' + row.tool);
        providers.add(row.tool);
        tool.cost=row.cost;
        const common={concept:'intent-result',intent:intent.name,tool:row.tool,input:variable('input'),value:variable('value')};
        native(id+'_claim','kb.pattern',common);
        native(id+'_provides','tool.provide',{tool:tool.id,pattern:ref('role_'+id+'_claim')});
        native(id+'_observe','tool.observe',{outcome:outcome.id,pattern:ref('role_'+id+'_claim'),required:true});
        const fact=ref('role_'+id+'_fact');
        binding(id+'_fact','binding.fact',{outcome:ok.id,concept:'intent-result'});
        for (const [role,value] of [['intent',intent.name],['tool',row.tool]])
            binding(id+'_'+role,'binding.field',{fact,role,source:'literal',value});
        binding(id+'_input','binding.field',{fact,role:'input',source:'argument',name:'input'});
        binding(id+'_value','binding.field',{fact,role:'value',source:'result',path:'/value'});
        if (row.after) {
            const prior=declarations.find(candidate => candidate.type==='routing.effect' && candidate.id.$ref===row.after.$ref);
            if (!prior || prior.id.$ref===id || prior.intent.$ref!==row.intent.$ref || !prior.fallback)
                throw Error('An alternate must name its own declared definitive-miss premise');
            native(id+'_miss','kb.pattern',{concept:'cognition-result',tool:prior.tool,input:variable('input'),
                status:'not-found',complete:false,usable:false});
            const lastNeed=catalog.filter(native => native.type==='tool.need' && native.tool.$ref===tool.id.$ref)
                .reduce((last,native) => Math.max(last,native.order),0);
            native(id+'_precondition','tool.need',{tool:tool.id,order:lastNeed+1,pattern:ref('role_'+id+'_miss')});
        }
        if (row.fallback) {
            const miss=catalog.find(native => native.type==='tool.outcome' && native.tool.$ref===tool.id.$ref && native.name==='not-found');
            if (miss?.action !== 'stop' || miss.applied !== 'none') throw Error('Only definite read misses can enable fallback');
            // A qualified factual adapter can stop separately on ambiguous or uncertain readings.
            miss.action='continue';
        }
    }
    const assigned = new Set();
    for (const row of declarations.filter(row => row.type === 'routing.need')) {
        const intent = intents.get(row.intent.$ref);
        const tool = catalog.find(native => native.type === 'tool.spec' && native.name === row.tool);
        const key = row.tool + '/' + row.role;
        const port = tool && catalog.find(native => native.type === 'tool.param' &&
            native.tool.$ref === tool.id.$ref && native.name === 'evidence_' + row.role);
        const need = port && catalog.filter(native => native.type === 'tool.need' && native.tool.$ref === tool.id.$ref)
            .map(link => catalog.find(pattern => pattern.id.$ref === link.pattern.$ref))
            .find(pattern => pattern?.concept === 'cognition-result' && pattern.value?.$var === port.variable.$var);
        if (!intent || !need || assigned.has(key) || !declarations.some(candidate =>
            candidate.type === 'routing.effect' && candidate.intent.$ref === row.intent.$ref))
            throw Error('An intent prerequisite must bind a unique existing evidence port with declared producers');
        assigned.add(key);
        providers.add(row.tool);
        Object.assign(need,{concept:'intent-result',intent:intent.name});
        for (const field of ['tool','status','complete','usable']) delete need[field];
    }
    const catalogText=serializeCircuit(catalog),bindingText=serializeCircuit(bindings);
    const loaded = loadCatalog(catalogText);
    const byName = new Map(loaded.tools.map(tool => [tool.name,tool]));
    const checked = new Set();
    const offered = new Set(loaded.tools.flatMap(tool => tool.provides.map(pattern => pattern.concept)));
    function checkProvider(tool, path = new Set()) {
        if (!tool || !['pure','read'].includes(tool.kind) || path.has(tool.name))
            throw Error('An intent may reach only read-only registered providers');
        if (checked.has(tool.name)) return;
        const ancestors = new Set([...path,tool.name]);
        for (const need of tool.needs) {
            // Existing workspace revisions are supplied by the session. A
            // native planner can read a state prerequisite, never create it
            // with an undeclared write.
            if (loaded.facts.get(need.concept)?.mode === 'state' && !offered.has(need.concept)) continue;
            if (need.concept === 'intent-result' && typeof need.intent === 'string') {
                const alternatives = loaded.tools.filter(candidate => candidate.provides.some(pattern =>
                    pattern.concept === 'intent-result' && pattern.intent === need.intent));
                if (!alternatives.length) throw Error('An intent prerequisite has no registered provider');
                for (const alternative of alternatives) checkProvider(alternative,ancestors);
                continue;
            }
            if (need.concept !== 'cognition-result' || typeof need.tool !== 'string')
                throw Error('An intent provider must name its complete read-only evidence prerequisites');
            checkProvider(byName.get(need.tool),ancestors);
        }
        checked.add(tool.name);
    }
    for (const name of providers) checkProvider(byName.get(name));
    return {...compiled,catalogText,bindingText};
}
