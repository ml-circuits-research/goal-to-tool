# Sursa pentru o extensie independentă

[weighted-mean.mjs](../../examples/learning-extension/weighted-mean.mjs) exportă `weightedMean(samples)`. Fiecare eșantion are o valoare numerică finită și o pondere numerică finită nenegativă. Suma ponderilor trebuie să fie strict pozitivă. Un lot conține între 1 și 10.000 de eșantioane. Operația este pură și sincronă; nu citește fișiere, rețea sau contextul conversației.

Rezultatul are media ponderată, suma ponderilor și numărul eșantioanelor. Validarea tipurilor/limitelor produce `TypeError`, iar o sumă nulă sau un overflow produce `RangeError`. Calculele folosesc numere IEEE-754 din JavaScript; rezultatul nu reprezintă aritmetică rațională exactă.

Acest modul servește testării independente a procedurii prin care un coding agent adaugă o capabilitate din cod și documentație. Extensia nu înlocuiește și nu crește catalogul implicit de 100 de tooluri.
