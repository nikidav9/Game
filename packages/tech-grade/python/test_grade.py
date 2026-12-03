import json
from pathlib import Path
import subprocess
import sys
import unittest

PROGRAM = Path(__file__).with_name("grade.py")


def run(chapter, source, timeout=2):
    child = subprocess.run(
        [sys.executable, "-I", "-S", str(PROGRAM)],
        input=json.dumps({"chapterId": chapter, "source": source}),
        encoding="utf-8", capture_output=True, timeout=timeout, check=True,
    )
    if child.stderr:
        raise AssertionError(child.stderr)
    return json.loads(child.stdout)


class Grading(unittest.TestCase):
    def assert_passes(self, chapter, source):
        result = run(chapter, source)
        self.assertTrue(result["passed"], result["message"])

    def test_integer_calculation(self):
        self.assert_passes("totals", "def total(p, q):\n    subtotal = p*q\n    return subtotal")

    def test_preserve_order_with_list_loop_and_dictionary(self):
        self.assert_passes("orders", """
def unique_orders(events):
    output = []
    available = {}
    for value in events:
        if value not in available:
            available[value] = True
            output.append(value)
    return output
""")
        self.assert_passes("orders", "def unique_orders(events):\n    return list(dict.fromkeys(events))")

    def test_helper_function_and_catch(self):
        self.assert_passes("modules", """
def readiness(code):
    if 200 <= code < 300:
        return 'scheduled'
    raise ValueError('service unavailable')

def delivery_state(result):
    try:
        return readiness(result.get('status'))
    except ValueError:
        return 'retry'
""")

    def test_edge_cases(self):
        self.assert_passes("tests", "def remaining_count(total, returned):\n    assert returned <= total\n    return total - returned")

    def test_index_comprehension_and_alternative_loop(self):
        self.assert_passes("performance", """
def index_orders(order_ids):
    return {value: i for i, value in enumerate(order_ids)}
""")
        self.assert_passes("performance", """
def index_orders(order_ids):
    output = {}
    for i in range(len(order_ids)):
        output[order_ids[i]] = i
    return output
""")

    def test_grade_public_and_additional_cases(self):
        result = run("totals", "def total(p, q):\n    return 25100 if p == 12550 else 0")
        self.assertFalse(result["passed"])
        self.assertIn("дополнительные", result["message"])
        result = run("tests", "def remaining_count(total, returned):\n    return False if returned == total else 4")
        self.assertFalse(result["passed"])
        self.assertIn("учебном примере", result["message"])
        self.assertNotIn("дополнительные", result["message"])

    def test_ordinary_invalid_and_disallowed_syntax(self):
        self.assertIn("синтаксис", run("totals", "def total(p, q)\n    return p*q")["message"])
        self.assertIn("подмножество", run("totals", "import math\ndef total(p, q):\n    return p*q")["message"])
        self.assertIn("Сохраните", run("totals", "def subtotal(p, q):\n    return p*q")["message"])

    def test_operations_collection_source_depth_and_output_bounds(self):
        for source in (
            "def total(p,q):\n    while True:\n        pass",
            "def total(p,q):\n    values = list(range(600))\n    return p*q",
            "def total(p,q):\n    for i in range(500):\n        print('пример')\n    return p*q",
            "def total(p,q):\n    return total(p,q)",
            "def total(p,q):\n    return " + ("[" * 40) + "0" + ("]" * 40),
            "#" * 8200,
        ):
            with self.subTest(source=source[:90]):
                self.assertFalse(run("totals", source)["passed"])

    def test_arithmetic_runtime_errors_are_explanatory(self):
        result = run("totals", "def total(p,q):\n    return p / q")
        self.assertFalse(result["passed"])
        result = run("totals", "def total(p,q):\n    return p / (q - q)")
        self.assertIn("ошибкой", result["message"])


if __name__ == "__main__":
    unittest.main()
