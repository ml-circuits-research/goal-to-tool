from unittest import TestCase, main

from generate import extract


class GenerationReceiptTests(TestCase):
    def test_keeps_unmodified_generic_question(self):
        sample = "Which unit is used to measure the output of [SUBJECT]?"
        self.assertEqual(extract(sample), (sample, "generated"))

    def test_preserves_missing_and_invalid_dispositions(self):
        self.assertEqual(extract("SKIP"), (None, "model-skip"))
        for answer in (
            "What unit is used?",
            "What unit does [SUBJECT] use? P123",
            "What unit does [SUBJECT] use?\nA metre.",
            "What distinguishes [SUBJECT] from [SUBJECT]?",
        ):
            with self.subTest(answer=answer):
                self.assertEqual(extract(answer), (None, "invalid-form"))


if __name__ == "__main__":
    main()
