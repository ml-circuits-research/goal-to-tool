import {readFileSync} from 'node:fs';
import {createThinkingSession} from '../../../lib/thinking-session.mjs';
import {createFragmentProjector} from '../root-projection/projector.mjs';
import {compileFixtureTools,makeTools} from '../world.mjs';
import {sha256} from '../freeze.mjs';
import {fixture,protocol as prior} from '../root-projection/cases.mjs';

export const atomicText=readFileSync(new URL('../root-projection/atomic.sop',import.meta.url),'utf8');
export const learnedText=readFileSync(new URL('../compression/selected.sop',import.meta.url),'utf8');
export const protocol={version:6,seeds:Array.from({length:40},(_,i)=>3001+i),contrasts:[0,1,2,3,4],
    arms:['baseline','atomic','learned'],limits:prior.limits};

export function fixtureSession(seed,{arm='learned',sessionId='learned_dialogue',journal,revision=0,
    transformWorld=world=>world,extendCatalog='',modifyProjection,unavailableEffect,runOptions={}}={}){
    const versions=new Map(protocol.contrasts.map(variant=>{
        const {world,original}=fixture(seed,variant);
        const scoped=transformWorld(world,variant);
        return [scoped.revision,{world:scoped,original,tools:makeTools(scoped)}];
    }));
    let current='edition-'+revision;
    const definitions=versions.get(current).tools.map((tool,index)=>({...tool,
        ...(tool.observedFacts.some(effect=>effect.concept===unavailableEffect)&&{unavailableReason:'fixture source unavailable'}),
        run(args,context){
        const scoped=versions.get(args.revision);
        return (scoped?.tools[index]??tool).run(args,context);
    }}));
    const compiled=compileFixtureTools(definitions);
    compiled.catalogText+='@count_value query.binding concept="lf-count" role="value"\n'+extendCatalog;
    const selector=createFragmentProjector({atomicText,learnedText:arm==='learned'?learnedText:'',catalog:compiled.catalogText});
    const requestProjection=arm==='baseline'?undefined:{
        id:'fixture_session_'+sha256(atomicText+(arm==='learned'?learnedText:'')),
        recognizes:selector.recognizes,
        project(original,{namespace,scope:saved}){
            const version=versions.get(saved?.revision??current);
            if(!version||saved&&version.world.source!==saved.source)throw Error('Scope is no longer authorized');
            const scope={source:version.world.source,revision:version.world.revision};
            const result={...selector.project(original,{...scope,namespace,bareRequest:true}),scope};
            return modifyProjection?modifyProjection(result):result;
        }};
    const session=createThinkingSession({sessionId,definitions,compiled,requestProjection,presentEvidence:true,
        runOptions:{limits:protocol.limits,...(journal&&{journal}),...runOptions}});
    return {session,requestProjection,catalogText:compiled.catalogText,select(variant){current='edition-'+variant;return versions.get(current);},
        original:versions.get(current).original};
}
