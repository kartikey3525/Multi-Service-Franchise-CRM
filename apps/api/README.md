# API

Express modular monolith and BullMQ worker. Controllers own HTTP, services own rules, repositories alone access Mongoose. Every route must declare permission; every partner repository query must be actor-scoped. API skeleton is served from `src/server.ts`; configuration is validated before startup.
