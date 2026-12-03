import {techDatasets} from '../../content/tech-tracks.mjs';

export const sqlSchema = `
CREATE TABLE products (id TEXT PRIMARY KEY, name TEXT NOT NULL, price INTEGER NOT NULL, cost INTEGER NOT NULL);
CREATE TABLE customers (id TEXT PRIMARY KEY, joined TEXT NOT NULL, channel TEXT NOT NULL);
CREATE TABLE orders (id TEXT PRIMARY KEY, customer_id TEXT REFERENCES customers(id), product_id TEXT REFERENCES products(id), quantity INTEGER NOT NULL, status TEXT NOT NULL, date TEXT NOT NULL);
CREATE TABLE returns (id TEXT PRIMARY KEY, order_id TEXT REFERENCES orders(id), quantity INTEGER NOT NULL);
CREATE TABLE ads (product_id TEXT REFERENCES products(id), spend INTEGER NOT NULL);
CREATE TABLE subscriptions (customer_id TEXT REFERENCES customers(id), start_date TEXT NOT NULL, status TEXT NOT NULL);
CREATE TABLE employees (id TEXT PRIMARY KEY, department TEXT NOT NULL);
`;

const columnsByTable = {
  products:['id','name','price','cost'],
  customers:['id','joined','channel'],
  orders:['id','customer_id','product_id','quantity','status','date'],
  returns:['id','order_id','quantity'],
  ads:['product_id','spend'],
  subscriptions:['customer_id','start_date','status'],
  employees:['id','department'],
};

// A spec for loading trusted instructional fixtures into SQLite or sql.js;
// execute only these predefined statements in the fixture loader.
export function sqlSeedStatements() {
  return Object.entries(columnsByTable).map(([table,columns]) => ({
    sql:'INSERT INTO '+table+' ('+columns.join(',')+') VALUES ('+columns.map(()=>'?').join(',')+')',
    parameters:techDatasets.sql[table].map(row=>columns.map(name=>row[name])),
  }));
}
