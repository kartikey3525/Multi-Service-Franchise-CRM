const rootUsername = process.env.MONGO_ROOT_USERNAME;
const rootPassword = process.env.MONGO_ROOT_PASSWORD;
const adminDatabase = db.getSiblingDB('admin');

try {
  if (adminDatabase.auth(rootUsername, rootPassword).ok === 1) {
    if (adminDatabase.runCommand({ ping: 1 }).ok === 1 && db.hello().isWritablePrimary) {
      quit(0);
    }
  }
} catch {
  // The first-user localhost exception is available only after a replica-set primary exists.
}

try {
  try {
    if (rs.status().ok !== 1) throw new Error('Replica set is not initialized');
  } catch {
    rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: 'db:27017' }] });
  }

  let isPrimary = false;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    if (db.hello().isWritablePrimary) {
      isPrimary = true;
      break;
    }
    sleep(1_000);
  }
  if (!isPrimary) throw new Error('MongoDB replica set did not elect a primary');

  adminDatabase.createUser({
    user: rootUsername,
    pwd: rootPassword,
    roles: [{ role: 'root', db: 'admin' }],
  });
  quit(0);
} catch (error) {
  print(error);
  quit(1);
}
