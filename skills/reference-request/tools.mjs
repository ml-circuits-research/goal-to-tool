import {field,result} from '../../tools/default/reasoning-common.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {lexicalTools} from '../lexicon/index.mjs';
import {comparable,overviewIntent} from './index.mjs';

const overviewTool='knowledge.lookup-topic-overview';
const overviewDictionary='knowledge.lookup-topic-senses';
const dictionaryProvider='knowledge.lookup-reference-senses';
const articleProvider='knowledge.lookup-term-explanation';
const dictionary=lexicalTools.find(tool=>tool.name==='dictionary.define');
const plain=value=>typeof value==='string'&&value.trim().length>0;
const validTerm=value=>plain(value)&&value.length<=100&&/^[\p{L}\p{N}\p{M}][\p{L}\p{N}\p{M} ’'(),-]*$/u.test(value);
const stems=title=>/^(.*?)\s+\(([^()]+)\)$/u.exec(title);
const parser=new Intl.Segmenter('en',{granularity:'sentence'});
const unavailable=(summary,status='not-found',value={})=>result(value,summary,{status,epistemic:'summary'});

function excerpt(passage) {
    const sentences=[...parser.segment(passage.text)].filter(row=>row.segment.trim());
    const first=sentences[0];
    if(!first || first.segment.trim().length>330)return null;
    const end=sentences[1]&&sentences[1].index+sentences[1].segment.length-first.index<=250?
        sentences[1].index+sentences[1].segment.length:first.index+first.segment.length;
    return {id:passage.id,title:passage.title,url:passage.url,source:passage.source,text:passage.text,
        start:first.index,end,...(passage.license&&{license:passage.license}),
        ...(passage.licenseUrl&&{licenseUrl:passage.licenseUrl}),
        ...(typeof passage.contributorsUrl==='string'&&passage.contributorsUrl.startsWith('https://')&&
            {contributorsUrl:passage.contributorsUrl}),
        ...(passage.sourceRevision&&{sourceRevision:passage.sourceRevision})};
}

function usable(passage) {
    return plain(passage?.id)&&plain(passage.title)&&plain(passage.text)&&passage.text.length<=12000&&
        plain(passage.source)&&plain(passage.url)&&passage.url.startsWith('https://')&&excerpt(passage);
}

async function search(topic,{passageSearch,signal}) {
    if(typeof passageSearch!=='function')return [];
    const index=await passageSearch();
    signal?.throwIfAborted();
    const page=await index.search(topic,{limit:16,maxShards:32,maxBytes:12_000_000,signal});
    signal?.throwIfAborted();
    return [...new Map((page?.passages??[]).filter(usable).map(row=>[row.id,row])).values()];
}

function exact(term,passages) {
    const key=comparable(term);
    return passages.filter(passage=>comparable(passage.title)===key);
}

function observed(title,citations,summary) {
    return result({title,citations},summary,{epistemic:'observed',evidence:citations});
}

function quoted(citation) { return citation.text.slice(citation.start,citation.end).trim(); }

function lead(citation) {
    return parser.segment(quoted(citation))[Symbol.iterator]().next().value.segment.trim();
}

function brief(citation) {
    const content=lead(citation);
    return content.length<=100?content:content.slice(0,100).replace(/\s+\S*$/u,'')+'…';
}

function relatedTitle(title,topic) {
    const wanted=comparable(topic);
    return wanted && (' '+comparable(title)+' ').includes(' '+wanted+' ');
}

function bindingChoices(topic,passages,related=false) {
    return passages.slice(0,6).map(row=>{
        const qualifiers=stems(row.title);
        const terms=[row.title,...(qualifiers?[qualifiers[2]]:[])];
        return {label:row.title+' — '+brief(excerpt(row)),terms,plan:{status:'grounded',reference:true,intent:overviewIntent,
            requestText:cognitiveRequest(overviewIntent,{topic,selectedTitle:row.title,selectedId:row.id,...(related&&{related:true})}),
            evidence:{selectedSource:row.id}}};
    });
}

function aliasExpansion(alias,passages) {
    return passages.filter(passage=>{
        const prefix=/^([^()]{2,100})\(([^()]{1,100})\)/u.exec(passage.text.trim());
        if(!prefix||comparable(prefix[1])!==comparable(passage.title))return false;
        const text=prefix[2], options=text.match(/[\p{L}\p{N}]+/gu)??[];
        return !/\b(?:not|never|except|unrelated|rather|mistakenly|incorrectly)\b/iu.test(text)&&
            (options.length===1 || /\b(?:shortened|abbreviated|known|called)\b/iu.test(text))&&
            options.includes(alias)&&comparable(passage.title).split(' ').map(word=>word[0]).join('').toUpperCase()===alias;
    });
}

export const referenceRequestTools=[
    {name:overviewTool,kind:'read',family:'knowledge',
        description:'Find directly named public articles or disambiguate a topic using sourced candidates.',
        inputFields:[field('topic','string'),field('selectedTitle','string',false),field('selectedId','string',false),field('related','boolean',false)],
        async run(input,context) {
            if(!validTerm(input?.topic)||Boolean(input.selectedTitle)!==Boolean(input.selectedId) ||
                input.selectedTitle&&!validTerm(input.selectedTitle)||input.related&&!input.selectedTitle)
                return unavailable('A complete public topic is required.','invalid');
            const key=comparable(input.topic);
            if(input.selectedTitle && !(input.related?relatedTitle(input.selectedTitle,input.topic):
                [comparable(input.selectedTitle),comparable(stems(input.selectedTitle)?.[1])].includes(key)))
                return unavailable('That article is outside the requested topic.','invalid');
            if (typeof context.passageSearch!=='function')
                return unavailable('The public article index is unavailable for “'+input.topic+'”.','invalid');
            const candidates=await search(input.selectedTitle??input.topic,context);
            const matched=input.selectedTitle ? exact(input.selectedTitle,candidates).filter(row=>row.id===input.selectedId) :
                candidates.filter(row=>comparable(row.title)===key||comparable(stems(row.title)?.[1])===key)
                    .filter(row=>comparable(stems(row.title)?.[2])!=='disambiguation');
            if(!matched.length) {
                if (!input.selectedTitle) {
                    const related=candidates.filter(row=>validTerm(row.title)&&relatedTitle(row.title,input.topic)&&
                        comparable(stems(row.title)?.[2])!=='disambiguation').slice(0,6);
                    if (related.length>1) {
                        const question='I found no direct title for “'+input.topic+'”. Which related article would you like?';
                        return unavailable(question,'invalid',{question,disposition:'related-choices',
                            choices:bindingChoices(input.topic,related,true),citations:related.map(excerpt)});
                    }
                    if (related.length===1) {
                        const citation=excerpt(related[0]);
                        return result({topic:input.topic,missing:['direct-topic'],citations:[citation]},
                            'I found no direct title for “'+input.topic+'”. A related article is '+citation.title+' — '+quoted(citation),
                            {status:'partial',epistemic:'summary',evidence:[citation]});
                    }
                }
                if (input.selectedTitle) return unavailable('I could not verify the selected article.','invalid');
                return unavailable('The public article search found no direct or related title for “'+input.topic+'”.');
            }
            if(matched.length>1) {
                const choices=bindingChoices(input.topic,matched);
                return unavailable('Which “'+input.topic+'” did you mean?','invalid',
                    {question:'Which “'+input.topic+'” did you mean?',choices,citations:matched.slice(0,6).map(excerpt)});
            }
            const citation=excerpt(matched[0]);
            return observed(citation.title,[citation],citation.title+' — '+quoted(citation));
        }},
    {...dictionary,name:overviewDictionary,description:'Look up the exact topic in the English dictionary after an article search miss.',
        inputFields:[field('topic','string')],
        async run(input,context) {
            if (!validTerm(input?.topic)||input.selectedTitle||input.selectedId||input.related)
                return unavailable('A complete unselected topic is required.','invalid');
            const lookup=await dictionary.run({word:input.topic},context);
            if (lookup.status==='not-found')
                return unavailable('I found no article in the public article search and no exact English dictionary entry for “'+input.topic+'”.');
            return lookup;
        }},
    {...dictionary,name:dictionaryProvider},
    {name:articleProvider,kind:'read',family:'knowledge',
        description:'Find an exact public term article or an independently documented expansion of an abbreviated modifier.',
        inputFields:[field('word','string'),field('partOfSpeech','string',false)],
        async run(input,context) {
            const word=input?.word;
            if(!validTerm(word)||input.partOfSpeech && input.partOfSpeech!=='noun')
                return unavailable('An identified noun or noun phrase is required.','invalid');
            const articles=exact(word,await search(word,context));
            if(articles.length===1) {
                const citation=excerpt(articles[0]);
                return observed(word,[citation],citation.title+' — '+quoted(citation));
            }
            const parts=word.split(/\s+/u);
            const head=parts.at(-1), modifier=parts.slice(0,-1).join(' ');
            if(!modifier||parts.length>6||!parts.every(part=>/^[\p{L}][\p{L}\p{M}'’-]*$/u.test(part)))
                return unavailable('I found neither a dictionary sense nor a directly named public article for “'+word+'”.');
            const alias=/^[A-Z]{2,6}$/u.test(modifier)?modifier:null;
            const [alternatives,heads]=await Promise.all([alias?search(alias,context):[],search(head,context)]);
            const expansions=alias?aliasExpansion(alias,alternatives):[], exactHeads=exact(head,heads);
            const expansion=expansions.length===1?excerpt(expansions[0]):null;
            const noun=exactHeads.length===1?excerpt(exactHeads[0]):null;
            const citations=[expansion,noun].filter(Boolean);
            if(expansion&&noun) {
                const composition=expansion.title.toLowerCase()+' '+head;
                return result({word,composition,disposition:'source-supported-composition',citations},
                    'The sources support reading “'+word+'” as “'+composition+'”.\n'+lead(expansion)+'\n'+lead(noun),
                    {epistemic:'summary',evidence:citations});
            }
            if(!citations.length)return unavailable('I found neither an exact definition nor a verified component of “'+word+'”.');
            const missing=[...(!expansion?['modifier']:[]),...(!noun?['head']:[]),'whole-term'];
            const detail=expansion ?
                'One source spells out “'+alias+'” as “'+expansion.title+'”. '+lead(expansion) :
                'I found a source for “'+head+'”. '+lead(noun);
            const limit=!expansion&&expansions.length>1 ?
                'The sources give several expansions of “'+modifier+'”, so the modifier remains unresolved.' :
                !expansion ? 'I could not verify the modifier “'+modifier+'” in this phrase.' :
                'I could not verify what “'+head+'” refers to in this expression.';
            return result({word,missing,citations},detail+' '+limit,
                {status:'partial',epistemic:'summary',evidence:citations});
        }},
];
