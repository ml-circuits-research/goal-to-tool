// Independently authored, disjoint from the development reader probes.
export const panel=[
    {id:'stone',record:'tile',title:'Tessera ledger',identity:'identity',
        labels:['Tile','Pattern','Thickness','Finish','Rack'],
        rows:[
            ['Aster','speckled',8,'glossy','North'],
            ['Beryl','striped',6,'satin','East'],
            ['Cygnus','striped',9,'matte','South'],
            ['Dahlia','plain',7,'speckled','West']
        ],
        checks:[
            ['How thick is Aster?','cell',8],
            ['What is the thickness of the speckled tile?','clarify','role'],
            ['What is the finish of the plain tile?','cell','speckled'],
            ['Which tiles are striped?','list',['b','c']],
            ['How many tiles are striped?','count',2],
            ['What thickness does Beryl have?','cell',6],
            ['Could you tell me the finish of Aster?','cell','glossy'],
            ['What is the thickness of the striped tile?','clarify','row'],
            ['What is the thickness of the frayed tile?',null],
            ['What is the finish of Beryl from the Ceramics ledger?',null],
            ['Change the thickness of Aster to twelve.',null],
            ['What was the finish of Aster in 1931?',null],
            ['What are the secret notes of Aster?',null]
        ]},
    {id:'catalog',record:'booklet',title:'Print room stock',identity:'identity',
        labels:['Booklet','Binding','Pages','Paper','Shelf'],
        rows:[
            ['Aster','stitched',32,'cotton','Upper'],
            ['Contour','stapled',48,'linen','Middle'],
            ['Nimbus','stapled',64,'recycled','Lower'],
            ['Folio','glued',54,'vellum','Cabinet']
        ],
        checks:[
            ['How many pages does Aster have?','cell',32],
            ['What is the paper of the stitched booklet?','cell','cotton'],
            ['How many booklets are stapled?','count',2],
            ['Which booklets are glued?','list',['d']],
            ['What paper does Nimbus have?','cell','recycled'],
            ['Tell me the pages of the stapled booklet.','clarify','row'],
            ['Do you know the paper of Contour?','cell','linen'],
            ['What is the binding of the vellum booklet?','cell','glued'],
            ['What is the paper of the leather booklet?',null],
            ['Which booklets are stapled in the archive?',null],
            ['Archive all glued booklets.',null],
            ['Is Folio likely to be glued next Tuesday?',null]
        ]},
    {id:'racing',record:'canoe',title:'Boathouse registry',identity:'identity',
        labels:['Canoe','Material','Length','Color','Berth'],
        rows:[
            ['Aster','aluminum',14,'green','Upper'],
            ['Wren','cedar',12,'white','Middle'],
            ['Osprey','cedar',18,'blue','Lower'],
            ['Longbow','fiberglass',15,'cedar','Yard']
        ],
        checks:[
            ['How long is Aster?','cell',14],
            ['What color is the aluminum canoe?','cell','green'],
            ['How many cedar canoes do we have?','clarify','role'],
            ['What is the length of the blue canoe?','cell',18],
            ['What is the material of the white canoe?','cell','cedar'],
            ['Which canoes are green?','list',['a']],
            ['Tell me the length of Longbow.','cell',15],
            ['What is the color of the fiberglass canoe?','cell','cedar'],
            ['What is the length of a mahogany canoe?',null],
            ['What is the length of Aster from a field guide?',null],
            ['Repaint the aluminum canoe.',null],
            ['What is the price of Aster?',null]
        ]},
    {id:'loom',record:'rug',title:'Loom register',identity:'identity',
        labels:['Rug','Border','Width','Fiber','Room'],
        rows:[
            ['Aster','knotted',96,'wool','Studio'],
            ['Vela','fringed',80,'cotton','Workshop'],
            ['Altair','fringed',88,'hemp','Storage'],
            ['Antares','braided',102,'jute','Gallery']
        ],
        checks:[
            ['How wide is Aster?','cell',96],
            ['What fiber is the knotted rug?','cell','wool'],
            ['Which rugs are fringed?','list',['b','c']],
            ['What is the width of the jute rug?','cell',102],
            ['What is the width of the fringed rug?','clarify','row'],
            ['Tell me the border of Antares.','cell','braided'],
            ['Which rugs have a braided border?','list',['d']],
            ['How many hemp rugs do we have?','count',1],
            ['What is the width of the bamboo rug?',null],
            ['What is the width of Aster in somebody else’s register?',null],
            ['Make Aster wider.',null],
            ['What is the average width of the rugs?',null]
        ]}
];

export function sourceData(spec){
    const ids=['identity','category','measure','qualifier','place'];
    const columns=spec.labels.map((label,index)=>({
        id:ids[index],label,type:index===2?'integer':'text',bind:index!==4,clarify:[1,3,4].includes(index),
        ...(index===2&&spec.id==='stone'&&{terms:['thick']}),
        ...(index===2&&spec.id==='racing'&&{terms:['long']}),
        ...(index===2&&spec.id==='loom'&&{terms:['wide']})
    }));
    columns.push({id:'private',label:'Secret notes',type:'text',access:'private'});
    return {id:spec.id,record:spec.record,title:spec.title,identity:spec.identity,columns,
        rows:spec.rows.map((values,index)=>({id:'abcd'[index],cells:{
            ...Object.fromEntries(values.map((value,i)=>[ids[i],value])),
            private:'sealed note '+index
        }}))};
}
