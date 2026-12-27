import mongoose from 'mongoose';

const diagnosticClients = new WeakSet();
let connectionErrorListenerAttached = false;

function safeMessage(message) {
  return String(message || 'Unknown MongoDB connection error.')
    .replace(/mongodb(?:\+srv)?:\/\/[^\s"'<>]+/gi, 'mongodb://[redacted]');
}

function describeError(error) {
  if (!error) return null;
  return {
    name: error.name || 'Error',
    message: safeMessage(error.message),
    ...(error.code !== undefined ? { code: error.code } : {})
  };
}

function describeTopology(topology) {
  if (!topology) return undefined;
  const servers = topology.servers instanceof Map
    ? [...topology.servers.entries()].map(([address, server]) => ({
      address,
      type: server.type,
      setName: server.setName,
      primary: server.primary,
      error: describeError(server.error)
    }))
    : undefined;
  return {
    type: topology.type,
    setName: topology.setName,
    error: describeError(topology.error),
    ...(servers ? { servers } : {})
  };
}

function describeConnectionFailure(error) {
  const errors = [];
  const seen = new Set();
  let current = error;
  while (current && !seen.has(current) && errors.length < 4) {
    seen.add(current);
    errors.push({
      ...describeError(current),
      ...(current.reason ? { reason: describeTopology(current.reason) } : {})
    });
    current = current.cause;
  }
  return { errors };
}

function logClientDiagnostics(client) {
  if (!client || diagnosticClients.has(client)) return;
  diagnosticClients.add(client);

  client.on('topologyDescriptionChanged', (event) => {
    console.info('MongoDB topology description changed:', JSON.stringify({
      previousType: event.previousDescription?.type,
      newType: event.newDescription?.type,
      configuredReplicaSet: client.options.replicaSet || null,
      advertisedReplicaSets: event.newDescription?.servers instanceof Map
        ? [...new Set([...event.newDescription.servers.values()]
          .map((server) => server.setName)
          .filter(Boolean))]
        : [],
      servers: event.newDescription?.servers instanceof Map
        ? [...event.newDescription.servers.entries()].map(([address, server]) => ({
          address,
          type: server.type,
          primary: server.primary,
          error: describeError(server.error)
        }))
        : []
    }));
  });

  client.on('serverHeartbeatSucceeded', (event) => {
    const configuredReplicaSet = client.options.replicaSet;
    const advertisedReplicaSet = event.reply?.setName;
    if (configuredReplicaSet && advertisedReplicaSet
      && configuredReplicaSet !== advertisedReplicaSet) {
      console.error('MongoDB replicaSet name mismatch:', JSON.stringify({
        configuredReplicaSet,
        advertisedReplicaSet,
        server: event.connectionId
      }));
    }
  });

  client.on('serverDescriptionChanged', (event) => {
    console.warn('MongoDB server description changed:', JSON.stringify({
      address: event.address,
      previousType: event.previousDescription?.type,
      newType: event.newDescription?.type,
      error: describeError(event.newDescription?.error)
    }));
  });

  client.on('serverHeartbeatStarted', (event) => {
    console.info('MongoDB server heartbeat started:', JSON.stringify({
      connectionId: event.connectionId,
      awaited: event.awaited
    }));
  });

  client.on('serverHeartbeatFailed', (event) => {
    console.warn('MongoDB server heartbeat failed:', JSON.stringify({
      connectionId: event.connectionId,
      duration: event.duration,
      failure: describeError(event.failure)
    }));
  });

  client.on('topologyClosed', (event) => {
    console.warn('MongoDB topology closed:', JSON.stringify({
      topologyId: event.topologyId
    }));
  });

  client.on('error', (error) => {
    console.error('MongoDB client error:', JSON.stringify(describeConnectionFailure(error)));
  });
}

export function logMongoUriSource(inheritedUri, dotenvUri) {
  const source = inheritedUri ? 'process environment' : dotenvUri ? '.env' : 'unset';
  console.info(`MONGODB_URI source: ${source}; URI value is not logged.`);
  if (inheritedUri && dotenvUri && inheritedUri !== dotenvUri) {
    console.warn('A process-level MONGODB_URI overrides the .env value; neither value is logged.');
  }
}

export function logMongoConnectionError(error, context = 'MongoDB connection failed') {
  console.error(`${context}:`, JSON.stringify(describeConnectionFailure(error)));
}

export async function connectDB({ serverSelectionTimeoutMS } = {}) {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error('MONGODB_URI is required to connect to MongoDB Atlas.');
  }

  const scheme = uri.match(/^(mongodb(?:\+srv)?):\/\//i)?.[1] || 'unknown';
  const authorityAndPath = uri.replace(/^[^:]+:\/\//, '').split('?', 1)[0];
  const authority = authorityAndPath.split('/', 1)[0];
  const hosts = authority.slice(authority.lastIndexOf('@') + 1).split(',');
  const query = new URLSearchParams(uri.split('?', 2)[1] || '');
  const tlsSetting = query.has('tls') ? query.get('tls') : query.has('ssl') ? query.get('ssl') : null;
  const connectionOptions = Number.isFinite(serverSelectionTimeoutMS)
    && serverSelectionTimeoutMS > 0
    ? { serverSelectionTimeoutMS }
    : {};

  console.info('MongoDB connection settings:', JSON.stringify({
    scheme,
    seedHostCount: hosts.length,
    tls: tlsSetting || (scheme === 'mongodb+srv' ? 'enabled by SRV default' : 'not specified'),
    replicaSetConfigured: query.has('replicaSet'),
    directConnectionConfigured: query.has('directConnection'),
    timeoutOptionsConfigured: [...query.keys()].filter((key) => /timeout/i.test(key)),
    mongooseOptions: 'none'
  }));

  if (scheme === 'mongodb' && hosts.some((host) => /\.mongodb\.net(?::\d+)?$/i.test(host))
    && !query.has('tls') && !query.has('ssl')) {
    console.warn('Direct MongoDB Atlas URI has no TLS/SSL query option; Atlas connections require TLS.');
  }
  if (scheme === 'mongodb' && hosts.some((host) => /-shard-\d+-\d+\./i.test(host))
    && !query.has('replicaSet')) {
    console.warn('Direct Atlas shard URI has no replicaSet query option.');
  }

  if (!connectionErrorListenerAttached) {
    mongoose.connection.on('error', (error) => {
      logMongoConnectionError(error, 'Mongoose connection event');
    });
    connectionErrorListenerAttached = true;
  }

  const connectionAttempt = mongoose.connect(uri, connectionOptions);
  try {
    logClientDiagnostics(mongoose.connection.getClient());
  } catch {
    // The Mongoose connection will still report the selection failure if no client is available yet.
  }

  await connectionAttempt;
  console.log('Connected to MongoDB.');
  return mongoose.connection;
}

export function requireDatabase(req, res, next) {
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({ error: 'MongoDB is not connected.' });
  }
  return next();
}
