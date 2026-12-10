import unittest
from pathlib import Path
from evaluate import compare, contrasts, gate
from model import mark
from prepare import candidate_pairs

class CompatibilityTests(unittest.TestCase):
    def test_distractor_is_original_same_type_and_does_not_appear_in_question(self):
        source='Nora Lake thanked Adam Birch and later sent a gift to Perry Snow.'
        output=candidate_pairs('Who thanked Adam Birch?',source,
                               [{'text':'Nora Lake','answer_start':0}],'case','article','fixture')
        self.assertTrue(output['same'])
        before,after=output['positive'],output['negative']
        self.assertEqual(before['text'][before['start']:before['end']],'Nora Lake')
        self.assertEqual(after['text'][after['start']:after['end']],'Perry Snow')

    def test_bracketing_preserves_literal_candidate_and_rejects_bad_coordinates(self):
        self.assertIn('[unused1] Mira [unused2]',mark({'text':'Mira waits.','start':0,'end':4}))
        with self.assertRaises(ValueError):
            mark({'text':'Mira waits.','start':0,'end':16})
        with self.assertRaises(ValueError):
            mark({'text':'[unused1] Mira waits.','start':10,'end':14})

    def test_counterfactuals_use_same_source_and_reciprocal_candidate_spans(self):
        fixture=Path(__file__).with_name('contrasts.zip')
        rows=contrasts(fixture)
        self.assertEqual(len(rows),36)
        for first,changed in zip(rows[::2],rows[1::2]):
            self.assertEqual(first['positive'],changed['negative'])
            self.assertEqual(changed['positive'],first['negative'])
            self.assertNotEqual(first['question'],changed['question'])

    def test_gate_rejects_unqualified_classifier_and_scores_ties(self):
        self.assertEqual(compare([2,2]),.5)
        self.assertIsNone(compare([2,None]))
        self.assertEqual(gate([{'test':[.75,.25]}]*20,'test'),.75)
        self.assertIsNone(gate([{'test':[.25,.75]}]*20,'test'))

if __name__=='__main__':unittest.main()
