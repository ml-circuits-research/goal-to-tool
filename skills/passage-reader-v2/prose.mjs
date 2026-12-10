// Original independent passages. Each question starts a new passage session.
const passage = (id, text, questions) => ({id,text,questions});
export const development = [
  passage('pumps', 'The council opened bids for three pump inspections after flooding on the south bank. The electricians were given keys to the municipal store, though it contained no testing equipment. During the inspection of the older pumping station, the technicians found a cracked ceramic seal. The cracked seal belonged to the intake assembly, which had been installed in November. The separate drainage motor was replaced after a vibration test. The council retained the inspection drawings at Wharf Office.', [
    ['What damage did the technicians find at the older pumping station?', ['a cracked ceramic seal','cracked ceramic seal']],
    ['Where were the inspection drawings kept?', ['Wharf Office']],
    ['Who manufactured the cracked seal?', []],
  ]),
  passage('orbit', 'The university station used two receivers during a rehearsal for the eclipse broadcast. The receiver on the roof could register very faint signals, but a leak had discoloured its housing. An engineer called Pilar Torres repaired the indoor receiver with a brass connector. The indoor receiver had worked since April. Hector Weiss painted the roof housing the day before the rehearsal. Both instruments had a shared control panel.', [
    ['Who restored the receiver that was inside the station?', ['Pilar Torres']],
    ['What did Pilar Torres use to repair the receiver?', ['a brass connector','brass connector']],
    ['Which eclipse did the station rehearse for?', []],
  ]),
  passage('bluebooks', 'The workshop project used two kinds of notebooks. Students kept a small blue book for observations and a large brown book for copied diagrams. At the end of each lesson they put their blue books on a shelf above the sink. Miss Howard took the brown books home to review them. She planned to buy more rulers when the stationery shop reopened.', [
    ['Where did the class leave its observation notebooks?', ['a shelf above the sink','the shelf above the sink','on a shelf above the sink']],
    ['Which books did Miss Howard review?', ['the brown books','brown books']],
    ['How many new rulers did Miss Howard plan to buy?', []],
  ]),
  passage('whistles', 'At the beginning of the summer the train dispatcher tested two whistle designs. A three-note whistle marked the early departure, and a single note marked the late departure. By July travellers found the early signal hard to hear in the rain. A new three-note whistle was made from copper instead of steel, though the late whistle kept its steel casing. The timetable did not change.', [
    ['What material was used for the replacement early whistle?', ['copper']],
    ['Which acoustic signal announced the late departure?', ['a single note','single note']],
    ['Why did the dispatcher move the late departure to July?', []],
  ]),
  passage('cedar', 'The Cedar Street archive reopened in 1986 after the wiring was replaced. No original letters were destroyed by the construction. Harriet Moss lent the archive her grandfather’s letters. She asked that the envelopes be stored separately because the ink on the addresses was starting to fade. The archive acquired several portraits in 1991, but these arrived with frames.', [
    ['Why did Harriet ask for the envelopes to be stored separately?', ['the ink on the addresses was starting to fade','because the ink on the addresses was starting to fade']],
    ['In which year did the archive reopen?', ['1986']],
    ['Who painted the portraits acquired in 1991?', []],
  ]),
  passage('tide', 'The classroom demonstration used 15 green counters and 12 blue counters. A wire frame held the green counters while the teacher moved them in circles. The blue counters rested on a tray and never moved. The teacher used the sound of a bell to end the exercise. On the following day she drew a curved diagram of the path on the board.', [
    ['How many counters were resting on the tray?', ['12','12 blue counters']],
    ['What signalled the end of the demonstration?', ['the sound of a bell','a bell','bell']],
    ['How many red counters did the classroom demonstration use?', []],
  ]),
];
export const sealed = [
  passage('shuttle', 'The winter shuttle drivers completed two rehearsals on the mountain roads. One route crossed a narrow bridge and continued towards the museum. Although the roads looked open at dawn, a rockslide had blocked the road to the museum. Priya Walker guided the shuttle along the southern road to the ranger station. After the rehearsal, Jamie Reed sketched the narrow bridge for the transport board.', [
    ['Why could the drivers not continue to the museum?', ['a rockslide had blocked the road to the museum','a rockslide had blocked the road','a rockslide','rockslide']],
    ['Who guided the shuttle to the ranger station?', ['Priya Walker']],
    ['What price did the museum charge to park a shuttle?', []],
  ]),
  passage('clocks', 'The shop kept two tower clocks through the renovation. The smaller one had run quickly since spring, while the larger clock had stopped completely. Maya Lake fixed the larger clock by replacing a bent spring. She brought the old spring to the shop and put it in a drawer marked Repairs. The clock faces were cleaned by different volunteers after the mechanism was repaired.', [
    ['How did Maya repair the larger clock?', ['by replacing a bent spring','replacing a bent spring']],
    ['Where was the worn piece put after the repair?', ['a drawer marked Repairs','in a drawer marked Repairs','a drawer']],
    ['Which volunteer wiped the face of the smaller clock?', []],
  ]),
  passage('violin', 'The chamber orchestra received three old instruments as gifts. A collector named Clara Kent loaned the orchestra a violin for its first concert. The cello in the cabinet belonged to the music school and could not be used in concerts. Naomi Singh repaired the strings on the violin in October. The conductor made a catalogue of the donations the following spring.', [
    ['Who provided the violin for the opening concert?', ['Clara Kent']],
    ['When were the violin strings repaired?', ['October','in October']],
    ['When was the school cello used in a concert?', []],
  ]),
  passage('fern', 'The garden team reopened the Fern Walk in late April. Workers placed signs at both ends because a shallow trench remained alongside the gravel. After a week of rain, water collected in the trench and splashed onto the path. Lena Watts put wooden boards beside the trench to keep walkers on the path. In May, the team widened a different path near the greenhouse and planted rosemary beside it.', [
    ['What had caused the staff to put signs at both ends of the Fern Walk?', ['a shallow trench remained alongside the gravel','a shallow trench','the trench']],
    ['Who laid the boards by the Fern Walk?', ['Lena Watts']],
    ['Which flowers did the staff plant along the Fern Walk?', []],
  ]),
  passage('triple', 'The survey office printed three separate maps in 1984. The red map labelled the mountain shelters. The blue map showed the reservoirs, and the green map traced the timber roads. A copy of the blue map went into the public library after the archivist noticed a misprint on the green map. All three maps were reproduced together in 1992.', [
    ['What did the green survey map show?', ['the timber roads','timber roads']],
    ['Where was the map showing the reservoirs taken?', ['the public library','public library']],
    ['Which reservoir was the largest on the blue map?', []],
  ]),
  passage('market', 'By the first Sunday of April, the market had opened two temporary entrances. Customers who took the train entered through a gate next to the ticket hall. The other gate opened onto the quay to admit vans bringing in vegetables. The dock gate closed during a storm in May, while the entrance beside the station stayed open. The weekly market had no other entrances until summer.', [
    ['Where was the market entrance for customers arriving by train?', ['next to the ticket hall','the ticket hall','beside the station']],
    ['Which gate shut during the storm?', ['the dock gate','dock gate','the gate onto the quay']],
    ['What time did the vans ordinarily reach the quay?', []],
  ]),
];
