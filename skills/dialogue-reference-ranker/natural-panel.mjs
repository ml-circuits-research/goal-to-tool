// Independent original prose for a live-receipt opportunity audit.
// The expected receipt and answer are evaluator-only fields.
export const stories = [
  {
    id: 'sailing',
    passage: 'Rosamund Keel repaired the dinghy at West Cove. Anton Merritt painted the boathouse at Lime Wharf. Rosamund paid the dock fee on Tuesday.',
    history: ['Who repaired the dinghy?', 'Who painted the boathouse?'],
    followup: 'Where did the person who repaired it do the work?',
    target: {turn: 1, antecedent: 'Rosamund Keel', answer: 'West Cove'}
  },
  {
    id: 'sound',
    passage: 'Imani Bell tuned the organ in the chapel. Saul Morton set up the microphone in the balcony. The organ was ready by noon.',
    history: ['Who tuned the organ?', 'Who set up the microphone?'],
    followup: 'Where did the one who tuned it work?',
    target: {turn: 1, antecedent: 'Imani Bell', answer: 'the chapel'}
  },
  {
    id: 'bakery',
    passage: 'Petra Lim delivered bread to Moss Hall. Cedric Owusu delivered fruit to the corner shop. Petra baked the bread before dawn.',
    history: ['Who delivered the bread?', 'Who delivered the fruit?'],
    followup: 'Where did the fruit courier go?',
    target: {turn: 2, antecedent: 'Cedric Owusu', answer: 'the corner shop'}
  },
  {
    id: 'greenhouse',
    passage: 'Nora Wyck planted the beans in a shaded bed. Levi Shah watered the tomatoes by the east wall. The beans were planted in May.',
    history: ['Who planted the beans?', 'Who watered the tomatoes?'],
    followup: 'Where did the bean grower plant them?',
    target: {turn: 1, antecedent: 'Nora Wyck', answer: 'a shaded bed'}
  },
  {
    id: 'subscription',
    passage: 'Milo Vance printed the newsletter on Monday. Omar Rose distributed the newsletters on Thursday. The desk held eighteen copies.',
    history: ['Who printed the newsletter?', 'Who distributed the newsletters?'],
    followup: 'When did the printer do that?',
    target: {turn: 1, antecedent: 'Milo Vance', answer: 'Monday'}
  },
  {
    id: 'costume',
    passage: 'Ada Moss mended the coat at the workbench. Joel Dyer ironed the shirt at the counter. The coat was made of wool.',
    history: ['Who mended the coat?', 'Who ironed the shirt?'],
    followup: 'Where did the one who ironed it work?',
    target: {turn: 2, antecedent: 'Joel Dyer', answer: 'the counter'}
  },
  {
    id: 'restoration',
    passage: 'Ines Polk cleaned a lamp on Monday. Freya Long cleaned a lamp on Tuesday. Neither lamp needed a new shade.',
    history: ['Who cleaned a lamp on Monday?', 'Who cleaned a lamp on Tuesday?'],
    followup: 'When did she clean it?',
    target: null,
    control: 'ambiguous'
  },
  {
    id: 'repair',
    passage: 'Thalia Ward repaired the clock on Thursday. Owen Reid oiled the hinges on Friday.',
    history: ['Who repaired the clock?', 'Who oiled the hinges?'],
    followup: 'What was her price for the repair?',
    target: null,
    control: 'absent-link'
  },
  {
    id: 'planning',
    passage: 'Edgar Liu booked the studio for June. Lenore Moss gave a public recital in August.',
    history: ['Who booked the studio?', 'Who gave a public recital?'],
    followup: 'When did the person who cancelled the recital do that?',
    target: null,
    control: 'unwitnessed-event'
  },
  {
    id: 'mill',
    passage: 'Elsa Stone fitted a new belt to the mill. Rafi Cole scrubbed the flour bins. Elsa tested the mill at sunrise.',
    history: ['Who fitted a new belt to the mill?', 'Who scrubbed the flour bins?'],
    followup: 'When did the person who fitted the belt test it?',
    target: {turn: 1, antecedent: 'Elsa Stone', answer: 'sunrise'}
  }
];
