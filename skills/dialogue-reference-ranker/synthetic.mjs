const splitDefinitions = {
  train: {
    seed: 314159, count: 4096, domains: ['coastal survey', 'orchestra rehearsal', 'parcel depot', 'market inspection'],
    names: ['Anya', 'Beckett', 'Celso', 'Devina', 'Enoch', 'Felicity', 'Grayson', 'Hadia'],
    grammar: ['What did {ref} do next?', 'What about the {ref}?', 'When did {ref} happen?']
  },
  calibration: {
    seed: 271828, count: 768, domains: ['outdoor festival', 'field museum'],
    names: ['Isolde', 'Jahan', 'Kyra', 'Lennox', 'Marisol', 'Nabil', 'Odelia', 'Priyank'],
    grammar: ['After that, what did {ref} do?', 'What did you say about that {ref}?', 'On what date did {ref} happen?']
  },
  heldout: {
    seed: 161803, count: 1536, domains: ['branch library', 'botanical workshop', 'canal expedition'],
    names: ['Quinta', 'Ronan', 'Salma', 'Teodoro', 'Uma', 'Viggo', 'Yara', 'Zebulon'],
    grammar: ['And {ref} did what after that?', 'Could you say more about the earlier {ref}?', 'Could you tell me when {ref} took place?']
  }
};
const roles = ['actor', 'recipient', 'object', 'event'];
const frames = ['move', 'meet', 'transfer', 'record'];
const controls = ['missing-receipt', 'wrong-source', 'ambiguity', 'absent-link'];

export function random(seed) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

export function makeGroups(split) {
  const {seed, count, names, domains, grammar} = splitDefinitions[split];
  const draw = random(seed);
  const choose = (items) => items[Math.floor(draw() * items.length)];
  const different = (items, value) => choose(items.filter((item) => item !== value));
  const sample = (value, fallback, probability) => draw() < probability ? value : fallback;
  return Array.from({length: count}, (_, index) => {
    const id = split + ':' + index;
    const story = choose(domains);
    const grammarIndex = Math.floor(draw() * grammar.length);
    const kind = grammarIndex === 2 ? 'event' : 'entity';
    const role = kind === 'event' ? 'event' : choose(roles.slice(0, 3));
    const focus = choose(['foreground', 'background']);
    const topic = id + ':topic';
    const number = draw() < 0.2 ? 'plural' : 'singular';
    const frame = choose(frames);
    const owner = choose(names);
    const control = draw() < 0.32 ? choose(controls) : null;
    const groupSize = 3 + Math.floor(draw() * 4);
    const query = {sourceId: id, turn: 10, kind, role, frame, focus, topic, number};
    if (!control && draw() < 0.17) query.explicitMention = owner;
    const recent = () => 9 - Math.floor(draw() * 6);
    const participants = [owner, ...names.filter((name) => name !== owner)];
    const observed = participants.slice(0, groupSize).map((mention, i) => {
      const linked = i === 0;
      const entityId = id + ':' + mention;
      const decoy = !linked;
      const earlier = linked ? Math.max(2, recent() - 1) : recent();
      return {
        id: entityId + ':receipt', entityId, mention,
        verified: control !== 'missing-receipt' || decoy,
        sourceId: control === 'wrong-source' && linked ? id + ':old' : id,
        turn: earlier,
        kind: sample(kind, kind === 'event' ? 'entity' : 'event', linked ? 1 : 0.86),
        role: sample(role, different(roles, role), linked ? 0.92 : 0.37),
        frame: sample(frame, different(frames, frame), linked ? 0.88 : 0.40),
        topic: sample(topic, id + ':subplot', linked ? 0.81 : 0.40),
        focus: sample(focus, focus === 'foreground' ? 'background' : 'foreground', linked ? 0.67 : 0.45),
        number: sample(number, number === 'plural' ? 'singular' : 'plural', linked ? 0.90 : 0.74),
        directWitness: draw() < (linked ? 0.84 : 0.52),
        activeTopic: draw() < (linked ? 0.73 : 0.39)
      };
    });
    observed[0].number = number;
    if (control === 'missing-receipt' || control === 'wrong-source') {
      // An explicit surface mention makes decoys ineligible when its receipt is lost.
      query.explicitMention = owner;
    } else if (control === 'ambiguity') {
      const rival = observed[1];
      observed[1] = {...observed[0], id: rival.id, entityId: rival.entityId, mention: rival.mention};
    } else if (control === 'absent-link') {
      // The owner belongs to the story and its receipt can look entirely plausible,
      // but the queried relation has no source witness.
    }
    const intendedEntity = control ? null : observed[0].entityId;
    // The source ledger follows the story link and is independent of scoring cues.
    const sourceLinks = intendedEntity ? [{entityId: intendedEntity, role, frame}] : [];
    for (let i = observed.length - 1; i > 0; i--) {
      const j = Math.floor(draw() * (i + 1));
      [observed[i], observed[j]] = [observed[j], observed[i]];
    }
    const ref = query.explicitMention ?? (kind === 'event' ? 'that event' : grammarIndex === 0 ? (number === 'plural' ? 'they' : 'she') : 'participant');
    return {id, story, text: grammar[grammarIndex].replace('{ref}', ref),
      query, candidates: observed, intendedEntity, sourceLinks, control};
  });
}

export function verifySynthetic(group, candidateId) {
  const selected = group.candidates.find(({id}) => id === candidateId);
  return Boolean(selected?.verified && selected.sourceId === group.query.sourceId &&
    group.sourceLinks.some((link) => link.entityId === selected.entityId &&
      link.role === group.query.role && link.frame === group.query.frame));
}
