/** Check declared producer roles for presentation only. The planner matches the same contracts and rules. */
export function providesIntent(catalog, tool, intent) {
    return Boolean(catalog.tools.find(candidate=>candidate.name===tool)?.provides.some(pattern=>
        pattern.concept==='intent-result'&&pattern.intent===intent) ||
        catalog.rules.some(rule=>rule.head.concept==='intent-result'&&rule.head.intent===intent&&
            rule.head.tool===tool&&rule.needs.some(need=>need.concept==='cognition-result'&&need.tool===tool&&
                need.status==='ok'&&need.complete===true&&need.usable===true)));
}
