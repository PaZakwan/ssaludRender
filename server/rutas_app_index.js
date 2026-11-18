const express = require("express");
const history = require("connect-history-api-fallback");

const {clgFalla} = require(process.env.MAIN_FOLDER + "/tools/console");

// Funcion para buscar archivos en la carpeta y subcarpetas.
const {resolve, dirname} = require("path");
const fs = require("fs/promises");

const getRutas = async function (dir) {
  const subdirs = await fs.readdir(dir);
  const files = await Promise.all(
    subdirs.map(async (subdir) => {
      const res = resolve(dir, subdir);
      const stats = await fs.stat(res);
      return stats.isDirectory() ? getRutas(res) : res;
    })
  );
  return files.reduce((a, f) => a.concat(f), []);
};

const loadRutasModulos = async function ({routerPrincipal, apiPath}) {
  try {
    const files = await getRutas(resolve(__dirname, "./modulos"));

    for (const ruta of files) {
      if (ruta.includes("rutas")) {
        try {
          const moduloRuta = require(ruta);
          routerPrincipal.use(apiPath, moduloRuta.app ?? moduloRuta);
        } catch (error) {
          clgFalla({
            name: "loadRutasModulos ERROR",
            falla: `Error de ruta en: ${ruta}`,
            type: "otros",
          });
          throw error;
        }
      }
    }

    return true;
  } catch (err) {
    clgFalla({
      name: "loadRutasModulos CATCH",
      falla: err,
      type: "otros",
    });
    throw err;
  }
};

// FUNCION PARA CARGAR LAS RUTAS WEB Y DE LA API (Y LOS MODELOS DE MONGOOSE)
const startRutasApp = async ({routerPrincipal, apiPath}) => {
  try {
    const ruta_api = `${process.env.SUBFOLDER_APP === "/" ? "" : process.env.SUBFOLDER_APP}${apiPath}`;

    // 1. RUTAS DE LA API
    // Chequeo de estado del servidor Nodejs
    routerPrincipal.get([`${ruta_api}/health`, `${ruta_api}/ping`], (req, res) =>
      res.sendStatus(200)
    );
    // Changelog de la API
    routerPrincipal.get(`${ruta_api}/system/changelog`, async (req, res) => {
      const changelog = await fs.readFile(resolve(__dirname, "../CHANGELOG.md"), "utf8");
      return res.status(200).json({
        ok: true,
        changelog,
      });
    });
    // ToDo de la API
    routerPrincipal.get(`${ruta_api}/system/ToDoList`, async (req, res) => {
      const ToDoList = await fs.readFile(resolve(__dirname, "../ToDo.md"), "utf8");
      return res.status(200).json({
        ok: true,
        ToDoList,
      });
    });

    // Configuración global de rutas de la API
    await loadRutasModulos({routerPrincipal, apiPath: ruta_api});

    // 2. RUTAS WEB (GETs) A LA RAIZ (public o SUBFOLDER_APP de public)
    const ruta_public_fisica = resolve(
      __dirname,
      "..",
      "public",
      // "publicOld",
      process.env.SUBFOLDER_APP.replace(/^\//, "")
    );

    // Estaticos existentes
    routerPrincipal.use(`${process.env.SUBFOLDER_APP}`, express.static(ruta_public_fisica));
    // re-direccionamiento de Vue
    routerPrincipal.use(
      `${process.env.SUBFOLDER_APP}`,
      history({
        index: "/index.html", // Si falla una ruta interna, vuelve al index de la subcarpeta (relativo)
        verbose: false,
        disableDotRule: false,
      })
    );
    // Dinamicos creados por Vue
    routerPrincipal.use(`${process.env.SUBFOLDER_APP}`, express.static(ruta_public_fisica));

    // 3. Crear config.json en public que usara el Front para saber donde esta la API.
    const ruta_public_config = resolve(ruta_public_fisica, "static", "config.json");
    const public_config = {
      URL: `https://${process.env.BASE_URL}${process.env.TRUST_PROXY ? "" : `:${process.env.PORT}`}${ruta_api}`,
    };
    await fs.mkdir(dirname(ruta_public_config), {recursive: true});
    await fs.writeFile(ruta_public_config, JSON.stringify(public_config, null, 2), "utf-8");

    // 4. RUTAS DE ERRORES
    // 404 - Si no encuentra la ruta
    routerPrincipal.use((req, res, next) => {
      return res.status(404).json({
        ok: false,
        err: {
          message: "Ruta Inexistente",
          data: `${req.protocol}-${req.method}: ${req.originalUrl}`,
        },
      });
    });

    // 500 - Si ocurre algun error en la app (routerPrincipal)
    routerPrincipal.use((err, req, res, next) => {
      clgFalla({
        name: "RutasApi",
        falla: err,
      });
      return res.status(500).json({
        ok: false,
        err: {
          message: "Error Interno en el Servidor",
          data: `${err.name}: ${err.message}`,
        },
      });
    });
  } catch (error) {
    clgFalla({
      name: "startRutasApp CATCH",
      falla: error,
      type: "otros",
    });
    throw error;
  }
};

exports.startRutasApp = startRutasApp;
