import unittest
from extraction import decimal_value, date_value, extract, read_tsv

class ExtractionTest(unittest.TestCase):
    def test_colombian_amounts(self):
        self.assertEqual(decimal_value("1.234.567,50", True), "1234567.50")
        self.assertEqual(decimal_value("80.000", True), "80000")
        self.assertIsNone(decimal_value("1.234"))
        self.assertIsNone(decimal_value("1,234.50", True))
        self.assertIsNone(decimal_value("-100", True))
    def test_dates(self):
        self.assertEqual(date_value("04/12/2026"), "2026-12-04")
        self.assertIsNone(date_value("31/02/2026"))
    def test_labeled_fields(self):
        fields, warnings = extract([
            ("Factura No: F-001",95,3),("Placa: ABC123",91,2),
            ("Cantidad: 100",93,2),("Precio unitario: $ 80.000",94,4),
            ("Total: 8.000.000",95,2),("Destino: Bogotá",96,2)])
        self.assertEqual(fields["total_amount"]["value"],"8000000")
        self.assertEqual(fields["destination"]["value"],"Bogotá")
        self.assertEqual(fields["document_number"]["value"],"F-001")
        self.assertEqual(warnings,[])
    def test_conflicting_values(self):
        fields,warnings=extract([("Cantidad: 10",90,2),("Cantidad: 11",91,2)])
        self.assertNotIn("quantity",fields)
        self.assertTrue(any("contradictorios" in w for w in warnings))
    def test_mismatch(self):
        fields,warnings=extract([("Cantidad: 2",90,2),("Precio unitario: 100",95,3),("Total: 400",70,2)])
        self.assertTrue(any("no coincide" in w for w in warnings))
        self.assertTrue(any("confianza" in w for w in warnings))
    def test_ignores_identity_and_unlabeled_values(self):
        fields,warnings=extract([("Cédula: 1234567890",90,2),("700000",90,1)])
        self.assertEqual(fields,{})
    def test_tsv(self):
        tsv="level\tpage_num\tblock_num\tpar_num\tline_num\tconf\ttext\n5\t1\t1\t1\t1\t90\tCantidad:\n5\t1\t1\t1\t1\t80\t100\n"
        self.assertEqual(read_tsv(tsv),[("Cantidad: 100",85.0,2)])

if __name__=="__main__":
    unittest.main()
