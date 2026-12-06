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
    def test_weighing_profile(self):
        fields,warnings=extract([("Peso bruto (kg): 1.200,500",95,4),("Tara: 200,500 kg",95,3),("Peso neto: 1000 kg",95,4),("Báscula: Bodega Norte",90,3),("Tiquete: T-018",90,2)],"lot_receipt")
        self.assertEqual(fields["gross_kg"]["value"],"1200.500")
        self.assertEqual(fields["tare_kg"]["value"],"200.500")
        self.assertEqual(fields["net_kg"]["value"],"1000")
        self.assertEqual(fields["scale_name"]["value"],"Bodega Norte")
        self.assertEqual(fields["ticket_reference"]["value"],"T-018")
        self.assertNotIn("weight_kg",fields)
        self.assertEqual(warnings,[])
    def test_inconsistent_weights(self):
        fields,warnings=extract([("Peso bruto: 100",99,3),("Tara: 20",99,2),("Peso neto: 90",99,3)],"delivery_proof")
        self.assertTrue(any("no coincide" in w for w in warnings))
        self.assertEqual(fields["net_kg"]["value"],"90")
    def test_invoice_profile(self):
        fields,warnings=extract([("Subtotal: 100.000",90,2),("IVA: 19.000",90,2),("Descuento: 5.000",90,2),("Total: 114.000",90,2),("Tara: 15",99,2)],"invoice_original")
        self.assertEqual(fields["tax_amount"]["value"],"19000")
        self.assertNotIn("tare_kg",fields)
        self.assertEqual(warnings,[])
    def test_transport_profile(self):
        fields,warnings=extract([("Remesa: R-2",99,2),("Valor flete: 100.000",99,3),("Valor descargue: 25.000",99,3),("Cédula: 1234567890",99,2)],"dispatch_photo")
        self.assertEqual(fields["transport_reference"]["value"],"R-2")
        self.assertEqual(fields["freight_amount"]["value"],"100000")
        self.assertEqual(fields["unloading_amount"]["value"],"25000")
        self.assertEqual(len(fields),3)
    def test_tsv(self):
        tsv="level\tpage_num\tblock_num\tpar_num\tline_num\tconf\ttext\n5\t1\t1\t1\t1\t90\tCantidad:\n5\t1\t1\t1\t1\t80\t100\n"
        self.assertEqual(read_tsv(tsv),[("Cantidad: 100",85.0,2)])

if __name__=="__main__":
    unittest.main()
