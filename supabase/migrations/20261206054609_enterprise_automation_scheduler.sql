create extension if not exists pg_cron;
select cron.schedule('agrodespacho-enterprise-automation','*/5 * * * *','select private.automation_tick();');
