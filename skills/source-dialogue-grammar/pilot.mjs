const row = (id, story, first, next, answer) => ({id,story,first,next,answer});

export const development = [
  row('records','Joanna Reid stored the survey notes at Birch Hall. Mateo Ruiz stored the survey notes at Alder Hall.',
    'Where did Joanna Reid store the survey notes?','What about Mateo Ruiz?','Alder Hall'),
  row('ropes','Alicia Park tested the rescue rope. She noted the damaged clips at Cedar Yard. Alicia Park stored the rescue rope at Moss Depot.',
    'Who tested the rescue rope?','Where did she store the rescue rope?','Moss Depot'),
  row('paint','Evan Lee washed the paint brushes on Tuesday at Rock Studio. Lily Kent washed the paint brushes on Friday at Canal Studio.',
    'Where did Evan Lee wash the paint brushes?','Which day did he wash the paint brushes?','Tuesday'),
  row('seals','Sofia Hart checked the battery seals in June at River Lab. She wrote new labels for the batteries. Lena Silva checked the spare casings in July.',
    'Where did Sofia Hart check the battery seals?','What month did she check the battery seals?','June'),
  row('named-decoy','Lucy Reid mapped the ridge at Arrow Park. Frank Bell mapped the valley at Stone Park.',
    'Where did Lucy Reid map the ridge?','And what about Frank Bell?',''),
  row('shared-pronoun','Nadia Cole packed the filters. She cleaned the trays at Bridge Hall. Asha Reid checked the checklist. She removed the covers at Basin Lab.',
    'Who packed the filters?','Where did she remove the covers?','')
];
export const sealed = [
  row('lights','Tara Silva tested the lamps at Marble House. Robin Hill tested the lamps at Cotton Hall. Nico Orr carried the chairs.',
    'Where did Tara Silva test the lamps?','How about Robin Hill?','Cotton Hall'),
  row('ferry','Iris Reed inspected the ferry on Monday. Selma Rice inspected the ferry on Sunday. Mateo Sato inspected the train on Saturday.',
    'When did Iris Reed inspect the ferry?','What about Selma Rice?','Sunday'),
  row('easels','Rowan Hart repaired the display easels in June at Quarry Studio. She locked the workshop after dark. Nina Vale repaired the chairs in March.',
    'Where did Rowan Hart repair the display easels?','Which month did she repair the display easels?','June'),
  row('weather','Dana Bell logged the rainfall on Wednesday at Slate Farm. He checked the gauge every week. Dana Bell checked the water level at Cedar Farm.',
    'Where did Dana Bell log the rainfall?','What day did he log the rainfall?','Wednesday'),
  row('package','Noah Park counted the supply boxes. He checked the delivery tags at Basin Hall. Noah Park stored the supply boxes at Plains Depot.',
    'Who counted the supply boxes?','Where did he store the supply boxes?','Plains Depot'),
  row('model','Nina Lee mounted the radio model. She covered the display before lunch. Nina Lee presented the radio model on Thursday.',
    'Who mounted the radio model?','When did she present the radio model?','Thursday'),
  row('posts','Yara Chen painted the fence posts at Elm Yard. Sam Price painted the fence posts at Oak Yard on Friday.',
    'Where did Yara Chen paint the fence posts?','And what about Sam Price?','Oak Yard'),
  row('duplicate','Amir Voss catalogued the badges on Monday. Hana Bell catalogued the badges on Tuesday. Hana Bell catalogued the badges on Friday.',
    'When did Amir Voss catalogue the badges?','What about Hana Bell?',''),
  row('negated','Pia Ward wrapped the gift boxes. She stacked the cartons in Tuesday Hall. Pia Ward never opened the gift boxes at Willow Depot.',
    'Who wrapped the gift boxes?','Where did she open the gift boxes?',''),
  row('multiple-actors','Ella Hill measured the corridor. She filed the results. Mya Reed measured the doorway. She posted the schedule at Golden Hall.',
    'Who measured the corridor?','Where did she post the schedule?',''),
  row('extra','Dana Sato washed the used uniforms at Cedar Lab. Liza Cole washed the used uniforms at Willow Lab.',
    'Where did Dana Sato wash the used uniforms?','What about Liza Cole after Friday?',''),
  row('write-scope','Nora Hall exhibited the clay model at Fir Studio. Lena Cole exhibited the clay model at River Studio.',
    'Where did Nora Hall exhibit the clay model?','Set the width to 15','')
];
