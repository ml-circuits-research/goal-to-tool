# Reproduce and evaluate intuition v3 offline

Run one row with the three local host operations configured by the companion launcher.

## begin

### tier:null

### host

```json
{"op":"intuition-v3-corpus","args":{}}
```

### code

```javascript
if (!result.ok) throw new Error(result.stderr || "Corpus generation failed");
this.corpusMs = result.ms;
this.next("train");
```

## train

### tier:null

### host

```json
{"op":"intuition-v3-train","args":{}}
```

### code

```javascript
if (!result.ok) throw new Error(result.stderr || "Training failed");
this.trainMs = result.ms;
this.next("evaluate");
```

## evaluate

### tier:null

### host

```json
{"op":"intuition-v3-evaluate","args":{}}
```

### code

```javascript
if (!result.ok) throw new Error(result.stderr || "Evaluation failed");
this.end({corpusMs: this.corpusMs, trainMs: this.trainMs, evaluationMs: result.ms});
```
