-- LOCAL ONLY. Run once after creating a local Auth user via Studio.
\set ON_ERROR_STOP on
\prompt 'Correo del usuario local existente: ' owner_email
begin;
select id as owner_id from auth.users where lower(email)=lower(:'owner_email') \gset
insert into public.organizations(name) select 'AgroDespacho Demo' where not exists(select 1 from public.organizations where name='AgroDespacho Demo') returning id as org_id \gset
insert into public.memberships(organization_id,user_id,role) values (:'org_id',:'owner_id','owner');
insert into public.branches(organization_id,name,municipality) values (:'org_id','Bodega principal','Tunja'),(:'org_id','Centro de acopio','Duitama');
insert into public.products(organization_id,sku,name,family,variety,grade) values
 (:'org_id','PAP-SUP','Papa superior','Tubérculos','Superior','Primera'),
 (:'org_id','PAP-PAS','Papa pastusa','Tubérculos','Pastusa','Primera'),
 (:'org_id','PAP-CRI','Papa criolla','Tubérculos','Criolla','Primera'),
 (:'org_id','PAP-R12','Papa R12','Tubérculos','R12','Primera'),
 (:'org_id','CEB-BLA','Cebolla cabezona blanca','Bulbos',null,'Primera'),
 (:'org_id','CEB-ROJ','Cebolla cabezona roja','Bulbos',null,'Primera'),
 (:'org_id','ZAN','Zanahoria','Raíces',null,'Primera'),
 (:'org_id','REM','Remolacha','Raíces',null,'Primera'),
 (:'org_id','REP','Repollo','Hortalizas',null,'Primera'),
 (:'org_id','LEC','Lechuga','Hortalizas',null,'Primera'),
 (:'org_id','TOM','Tomate','Hortalizas','Chonto','Primera'),
 (:'org_id','ARV','Arveja','Leguminosas',null,'Primera');
insert into public.presentations(organization_id,product_id,name,unit,nominal_kg)
 select organization_id,id,'Bulto demo 50 kg','bag',50 from public.products where organization_id=:'org_id' and family in ('Tubérculos','Bulbos','Raíces');
insert into public.presentations(organization_id,product_id,name,unit,nominal_kg)
 select organization_id,id,'Kilogramo','kg',1 from public.products where organization_id=:'org_id';
insert into public.daily_prices(organization_id,product_id,presentation_id,market,price_date,price_type,amount,source,created_by)
 select p.organization_id,p.product_id,p.id,'Mercado ficticio',current_date,'reference',case when unit='bag' then 80000 else 1600 end,'SIMULADO',:'owner_id' from public.presentations p where p.organization_id=:'org_id';
insert into public.parties(organization_id,display_name,person_type,municipality) values
 (:'org_id','Productor Demo A','natural','Ventaquemada'),(:'org_id','Productor Demo B','natural','Samacá'),(:'org_id','Comercializadora Demo A','legal','Bogotá'),(:'org_id','Conductor Demo A','natural','Tunja');
insert into public.party_roles(organization_id,party_id,role) select organization_id,id,case when display_name like 'Productor%' then 'producer' when display_name like 'Conductor%' then 'driver' else 'customer' end from public.parties where organization_id=:'org_id';
insert into public.driver_profiles(organization_id,party_id,license_category) select organization_id,id,'C2' from public.parties where organization_id=:'org_id' and display_name='Conductor Demo A';
-- Placas ficticias sin asociación con personas reales; capacidades solo para demo.
insert into public.vehicles(organization_id,plate,vehicle_type,capacity_kg) values (:'org_id','DEMO001','Camión sencillo',8000),(:'org_id','DEMO002','Doble troque',16000),(:'org_id','DEMO003','Tractocamión',30000);
commit;
