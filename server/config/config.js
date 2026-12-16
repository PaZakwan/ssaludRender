// ============================
//  Entorno
// ============================
process.env.NODE_ENV = process.env.NODE_ENV ?? "dev";

// ============================
//  Puerto
// ============================
process.env.PORT = process.env.PORT ?? (process.env.NODE_ENV === "dev" ? 443 : 3000);

// ============================
//  Vencimiento del Token
// ============================
// 60 segundos
// 60 minutos
// 24 horas
// 30 días
process.env.CADUCIDAD_TOKEN = process.env.CADUCIDAD_TOKEN ?? "2h";
// process.env.CADUCIDAD_TOKEN = 10000;

// ============================
//  Certificados SSL/TLS
// ============================

if (!process.env.TRUST_PROXY) {
  const path = require("path");
  process.env.KEY = path.join(__dirname, "cert/gisam.key.pem");
  process.env.CERT = path.join(__dirname, "cert/gisam.crt.pem");
  process.env.DH = path.join(__dirname, "cert/dhparam.pem");
}

// ============================
//  IP LOCAL O SERVIDOR
// ============================

if (!process.env.BASE_URL) {
  const ip = Object.values(require("os").networkInterfaces())
    .flat()
    .reduce(
      (ip, {internal, family, address}) =>
        ip || (!internal && (family === "IPv4" || family === 4) && address),
      ""
    );
  process.env.BASE_URL = ip;
}

// ============================
//  SUBFOLDER_APP
// ============================

// "sub_folder"
process.env.SUBFOLDER_APP = process.env.SUBFOLDER_APP ?? "/";
process.env.SUBFOLDER_APP = `/${process.env.SUBFOLDER_APP.replace(/^\/|\/$/g, "")}`;

// ============================
//  Configuracion de CORS
// ============================
process.env.CORS = JSON.stringify({
  // origin: "*",
  origin: [
    `http://${process.env.BASE_URL}`,
    `http://${process.env.BASE_URL}:${process.env.PORT}`,
    `http://${process.env.BASE_URL}:80`,
    "http://localhost",
    `http://localhost:${process.env.PORT}`,
    "http://localhost:80",
    "http://localhost:8080", //VUE develop
    `http://${process.env.BASE_URL}:8080`, //VUE develop
    `https://${process.env.BASE_URL}`,
    `https://${process.env.BASE_URL}:${process.env.PORT}`,
    `https://${process.env.BASE_URL}:443`,
    "https://localhost",
    `https://localhost:${process.env.PORT}`,
    "https://localhost:443",
    "https://localhost:8080", //VUE develop
    `https://${process.env.BASE_URL}:8080`, //VUE develop
  ], //servidor que deseas que consuma (FrontEnd) o (*) en caso que sea acceso libre
  credentials: true,
  methods: ["OPTIONS", "GET", "HEAD", "PUT", "PATCH", "POST", "DELETE"],
  allowedHeaders: ["Origin", "Content-Type", "Accept", "Authorization", "TimezoneOffset", "token"],
  optionsSuccessStatus: 200,
});

// ============================
//  SEED de autenticación
// ============================
process.env.SEED = process.env.SEED ?? "seed-desarrollo";

// ============================
//  Base de datos
// ============================
process.env.URLDB = process.env.MONGO_URI ?? "mongodb://127.0.0.1:27017/test";
if (process.env.NODE_ENV === "dev") {
  // bufferCommands: Tiempo de espera en la ejecucion de las query de mongo, no espera antes de retornar un error.
  // family: 4; No intenta conectar con IPv6.
  // serverSelectionTimeoutMS: Tiempo en retornar error de reconexion (30s).
  // heartbeatFrequencyMS: Cada cuanto consulta el estado de conectividad (30s)
  // journal: true; Fuerza a escribir en el Journal (disco duro) antes de responder "OK".
  process.env.DBoptions = JSON.stringify({
    bufferCommands: false,
    autoIndex: false,
    family: 4,
    serverSelectionTimeoutMS: 8 * 1000,
    heartbeatFrequencyMS: 10 * 1000,
    journal: true,
  });
  // VER EL TEMA DE Encriptacion -> 127.0.0.1 en el server local con certificado propio...
  //      Tutorial -> https://rajanmaharjan.medium.com/secure-your-mongodb-connections-ssl-tls-92e2addb3c89
  //      Client -> https://mongoosejs.com/docs/tutorials/ssl.html#tlsssl-validation
  //      Server -> https://www.mongodb.com/docs/manual/tutorial/configure-ssl
  // tls: true,
  // tlsAllowInvalidCertificates: true,
} else {
  process.env.DBoptions = JSON.stringify({
    bufferCommands: false,
    autoIndex: false,
    family: 4,
    serverSelectionTimeoutMS: 8 * 1000,
    heartbeatFrequencyMS: 10 * 1000,
    journal: true,
  });
  // VER EL TEMA DE CRAFTEO DE INDEXS....
  // CREAR indexes en los modelos segun consulta corresponda.
  //    https://www.mongodb.com/docs/v4.4/indexes/
  //    https://www.mongodb.com/docs/v4.4/tutorial/equality-sort-range-rule/#std-label-esr-indexing-rule
  //    https://stackoverflow.com/questions/64882609/mongodb-compound-index-with-sort-on-id-unique-index
}
