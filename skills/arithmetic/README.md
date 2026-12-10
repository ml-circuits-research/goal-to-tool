# Grounding explicit arithmetic

`createArithmeticGrounder({grammarText})` converts a complete arithmetic request into a typed call to `math.rational.evaluate`. The exact rational tool handles arithmetic and division. The grounder requires a checked semantic-goal circuit and one connected selected syntax reading whose lexical evidence matches the current input.

The grammar accepts decimal digit strings as integers and English cardinals such as “twenty-one”, “one hundred and two” and “three thousand forty”. Named scale groups must descend. Expressions can use unary minus or “negative”, parentheses, and explicit addition, subtraction, multiplication and division. Multiplication and division bind before addition and subtraction, and parentheses override precedence. Spoken fractions can be expressed as division, for example “one divided by two”.

A query can consist of the expression alone or use an explicit question frame. The dialogue prefixes “but” and “and” and the “what about” and “how about” frames still require a complete expression with two explicit operands. In “but one plus two?”, both operands come from the current selected reading. A previous result, claim or unresolved reference supplies no operand.

Scalar follow-ups and bare lists belong to the continuation layer. The arithmetic grammar leaves units, currency, decimal literals, implicit multiplication and combined non-arithmetic instructions unmatched.

A host can opt into native intent lowering with
`createArithmeticGrounder({grammarText,nativeIntents:true})`. The expression
tree is unchanged, but the semantic task requests the exact rational value
declared in the grammar instead of naming a calculator. The host installs
the declarative intent providers in its ThinkingSession catalog. The planner
then selects a registered read-only provider and the session returns the
provider's checked observation. Standalone grounding keeps the direct typed
request by default. [Provider declarations](../../catalog/default/intent-providers.sop) · [Transfer tests](../../tests/native-skill-intents.test.mjs)
