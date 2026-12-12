import unittest
from recovery import restore_baseline, restore_toc

def table(schema, name, count, digest="a"*64):
    return {"schema":schema,"table":name,"count":count,"digest":digest}

class RecoveryBaselineTests(unittest.TestCase):
    def setUp(self):
        self.catalog = table("public","fi_account_buckets",36)
        self.empty = table("public","organizations",0)
        self.full = table("public","organizations",1)
    def test_exact_catalog_only(self):
        self.assertEqual(restore_baseline([self.catalog,self.empty],[self.catalog,self.full]),{("public","fi_account_buckets")})
    def test_refuse_changed_reference(self):
        with self.assertRaises(ValueError):
            restore_baseline([table("public","fi_account_buckets",36,"b"*64),self.empty],[self.catalog,self.full])
    def test_refuse_nonempty_business(self):
        with self.assertRaises(ValueError):
            restore_baseline([self.catalog,self.full],[self.catalog,self.full])
    def test_refuse_missing_relation(self):
        with self.assertRaises(ValueError):
            restore_baseline([self.empty],[self.catalog,self.full])
    def test_toc_preserves_other_entries(self):
        catalog="10; 0 100 TABLE DATA public fi_account_buckets postgres"
        business="11; 0 101 TABLE DATA public organizations postgres"
        sequence="12; 0 0 SEQUENCE SET public something postgres"
        self.assertEqual(restore_toc("\n".join([catalog,business,sequence]),{("public","fi_account_buckets")}),";"+catalog+"\n"+business+"\n"+sequence+"\n")
        for bad in (business,catalog+"\n"+catalog):
            with self.assertRaises(ValueError):
                restore_toc(bad,{("public","fi_account_buckets")})
if __name__=="__main__":
    unittest.main()
