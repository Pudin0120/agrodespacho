import unittest
from consensus import combine_passes

class ConsensusTests(unittest.TestCase):
    def test_same_value_uses_lower_confidence(self):
        raw,fields,warnings,mean=combine_passes([("Total: 150.000",96,2)],[("Total: 150000",82,2)],"invoice_original")
        self.assertEqual(fields["total_amount"]["value"],"150000")
        self.assertEqual(fields["total_amount"]["confidence"],82)
        self.assertEqual(mean,96)
        self.assertEqual(raw,"Total: 150.000")
    def test_different_or_single_pass_values_not_proposed(self):
        _,fields,warnings,_=combine_passes([("Total: 150000",98,2),("Referencia: A-01",98,2)],[("Total: 150001",99,2)],"invoice_original")
        self.assertEqual(fields,{})
        self.assertTrue(any("contradictorias entre" in x for x in warnings))
        self.assertTrue(any("no corroborado" in x for x in warnings))
    def test_internal_conflict_cannot_be_resolved_by_second_pass(self):
        _,fields,_,_=combine_passes([("Cantidad: 100",90,2),("Cantidad: 101",99,2)],[("Cantidad: 100",99,2)],"lot_receipt")
        self.assertNotIn("quantity",fields)
    def test_protected_classification_in_either_pass(self):
        with self.assertRaisesRegex(ValueError,"protected_document"):
            combine_passes([("Total: 100",99,2)],[("CÉDULA DE CIUDADANÍA",99,3)],"invoice_original")
    def test_empty_secondary_does_not_confirm_fields(self):
        _,fields,warnings,_=combine_passes([("Peso bruto: 100",95,3)],[],"lot_receipt")
        self.assertEqual(fields,{})
        self.assertTrue(any("transcripción manual" in x for x in warnings))

if __name__=="__main__":
    unittest.main()
