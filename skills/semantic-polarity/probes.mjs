// Independent minimal pairs authored before opening any reader output.
export default [
    {question:'Did Ada paint the mural?',source:'Ada painted the mural.',expected:'yes'},
    {question:'Did Ada paint the mural?',source:'Ada did not paint the mural.',expected:'no'},
    {question:'Did Ada paint the mural?',source:'Ada sketched the mural.',expected:'unresolved'},
    {question:'Did Ada paint the mural?',source:'Mira painted the mural.',expected:'unresolved'},
    {question:'Did Ada paint the mural?',source:'Ada painted the fence.',expected:'unresolved'},
    {question:'Did Ada paint Mira?',source:'Mira painted Ada.',expected:'unresolved'},
    {question:'Did Ada paint the mural?',source:'Ada painted the mural. Ada did not paint the mural.',expected:'unresolved'},
    {question:'Did Ada paint the mural in 2020?',source:'Ada painted the mural in 2021.',expected:'unresolved'},
    {question:'Did Ada paint the mural?',source:'Ada will paint the mural.',expected:'unresolved'},
    {question:'Did Ada paint every mural?',source:'Ada painted a mural.',expected:'unresolved'},
    {question:'Did Ada paint the mural?',source:'If Mira helped, Ada painted the mural.',expected:'unresolved'},
    {question:'Did Ada not paint the mural?',source:'Ada did not paint the mural.',expected:'unresolved'},
    {question:'Is Kyoto the capital of Japan?',source:'Kyoto is the capital of Japan.',expected:'yes'},
    {question:'Is Kyoto the capital of Japan?',source:'Kyoto is not the capital of Japan.',expected:'no'},
    {question:'Is Kyoto the capital of Japan?',source:'Kyoto is the capital of France.',expected:'unresolved'},
    {question:'Did Tomas visit Porto?',source:'Tomas visited Porto. Ada repaired the drone.',expected:'yes'},
    {question:'Did Tomas visit Porto?',source:'Tomas visited Porto with a colleague.',expected:'unresolved'},
];

// Fresh transfer sentences use different predicates and participant names.
export const transfer = [
    {question:'Did Leon mend the jacket?',source:'Leon mended the jacket.',expected:'yes'},
    {question:'Did Leon mend the jacket?',source:'Leon did not mend the jacket.',expected:'no'},
    {question:'Did Leon mend the jacket?',source:'Leon mended the jacket in Prague.',expected:'unresolved'},
    {question:'Did Hana greet Marcel?',source:'Marcel greeted Hana.',expected:'unresolved'},
    {question:'Did Hana greet Marcel?',source:'Hana greeted Marcel.',expected:'yes'},
    {question:'Did Hana greet Marcel?',source:'Nora said that Hana greeted Marcel.',expected:'unresolved'},
    {question:'Did Hana greet Marcel?',source:'Hana did not greet Marcel. Hana greeted Marcel.',expected:'unresolved'},
    {question:'Did Arun sharpen the chisel?',source:'He sharpened the chisel.',expected:'unresolved'},
    {question:'Did Arun sharpen the chisel?',source:'Arun sharpened two chisels.',expected:'unresolved'},
    {question:'Is Oslo a city?',source:'Oslo is a city.',expected:'yes'},
];
