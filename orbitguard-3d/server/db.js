import pg from "pg";

const { Pool } = pg;

const pool = new Pool({
  user: "postgres",
  host: "localhost",
  database: "NEO_data",
  password: "H@rm@n02",
  port: 5432,
});

export default pool;