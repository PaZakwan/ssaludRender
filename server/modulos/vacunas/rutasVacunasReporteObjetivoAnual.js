const express = require("express");

const {verificaToken, verificaArrayPropValue} = require(
  process.env.MAIN_FOLDER + "/middlewares/autenticacion"
);

const {errorMessage} = require(process.env.MAIN_FOLDER + "/tools/errorHandler");
const {isObjectIdValid, dateUTC} = require(process.env.MAIN_FOLDER + "/tools/object");
const {mesShortNames, redondearA2Decimales} = require(process.env.MAIN_FOLDER + "/tools/string");

const VacunaInsumo = require("./models/vacuna_insumo");
const VacunaAplicacion = require("./models/vacuna_aplicacion");

const app = express();

// bucle de 12 [mesShortNames] para las prop aplicaciones, acumulativo y porcentaje
const createMesColumns = ({obj = {}, objetivo = {}, aplicacionesDB = {}}) => {
  mesShortNames.forEach((mes, indexMes) => {
    // cargar cantidad de aplicaciones (depende si dosis es "Todas" y luego si es embarazadas)
    if (objetivo._id) {
      if (objetivo.objetivo_anual?.["dosis"] === "Todas") {
        if (objetivo.objetivo_anual["only_embarazadas"]) {
          obj[`${mes} - Aplicaciones`] =
            aplicacionesDB[`${obj.id_vacuna}-${indexMes + 1}`]?.total_embarazadas ?? 0;
        } else {
          obj[`${mes} - Aplicaciones`] =
            aplicacionesDB[`${obj.id_vacuna}-${indexMes + 1}`]?.total_aplicaciones ?? 0;
        }
      } else {
        if (objetivo.objetivo_anual["only_embarazadas"]) {
          obj[`${mes} - Aplicaciones`] =
            aplicacionesDB[`${obj.id_vacuna}-${indexMes + 1}`]?.dosis_embarazadas?.[
              objetivo.objetivo_anual?.["dosis"]
            ] ?? 0;
        } else {
          obj[`${mes} - Aplicaciones`] =
            aplicacionesDB[`${obj.id_vacuna}-${indexMes + 1}`]?.dosis?.[
              objetivo.objetivo_anual?.["dosis"]
            ] ?? 0;
        }
      }
    } else {
      obj[`${mes} - Aplicaciones`] =
        aplicacionesDB[`${obj.id_vacuna}-${indexMes + 1}`]?.total_aplicaciones ?? 0;
    }

    // Calculando Acumulativo
    const acumulativoTemp =
      obj[`${mes} - Aplicaciones`] + (obj[`${mesShortNames[indexMes - 1]} - Acumulativo`] ?? 0);

    obj[`${mes} - Acumulativo`] = acumulativoTemp;

    // Calculando Porcentaje
    obj[`${mes} - Porcentaje`] =
      obj.Objetivo > 0
        ? `${redondearA2Decimales((acumulativoTemp * 100) / obj.Objetivo)} %`
        : "No Objetivo";
  });
};

// ============================
// Mostrar Aplicaciones y Porcentaje acumulativo Mensual del año por Vacuna con su Dosis respecto a la Poblacion Objetivo Anual.
//  Filtro: OPCIONALES(areas-insumos) -> tomar fecha actual para filtrar desde inicio del año hasta el final del mismo
//                      (si fecha actual es enero, tomar año pasado)
//  Out:    Vacuna <-> Dosis <-> Objetivo Anual <-> [Enero-Diciembre]-Aplicaciones <-> [Enero-Diciembre]-Objetivo(Acumulativo) <-> Total-Aplicaciones
// ============================
app.get(
  "/vacunas/reporte/objetivo-anual",
  [
    verificaToken,
    (req, res, next) => {
      req.verificacionArray = [{prop: "vacunas.reportes", value: 1}];
      next();
    },
    verificaArrayPropValue,
  ],
  async (req, res) => {
    try {
      let filtro = {fecha: {$gte: null, $lte: null}};

      const hoy = new Date();
      let fullYear = hoy.getUTCFullYear();
      if (hoy.getUTCMonth() === 0) {
        // Enero -> usar el año anterior
        fullYear--;
      }

      // desde
      filtro.fecha.$gte = dateUTC({
        date: `${fullYear}-01-01`,
        hours: "00:00:00.000",
        // timezone: req.get("timezoneoffset"),
      });
      if (filtro.fecha.$gte.error) {
        return errorMessage(res, {message: filtro.fecha.$gte}, 400);
      }
      // hasta
      filtro.fecha.$lte = dateUTC({
        date: `${fullYear}-12-31`,
        hours: "23:59:59.999",
        // timezone: req.get("timezoneoffset"),
      });
      if (filtro.fecha.$lte.error) {
        return errorMessage(res, {message: filtro.fecha.$lte}, 400);
      }

      // donde (opcional)
      if (req.query.areas) {
        filtro.origen = {
          $in: JSON.parse(req.query.areas),
        };
        for (const [index, area] of filtro.origen.$in.entries()) {
          if (isObjectIdValid(area)) {
            // regresa mongoose.Types.ObjectId(area);
            filtro.origen.$in[index] = isObjectIdValid(area);
          } else {
            return errorMessage(
              res,
              {message: "Uno de los Vacunatorios para el Reporte no es valido."},
              400
            );
          }
        }
      }

      // que (opcional)
      if (req.query.insumos) {
        filtro.insumo = {
          $in: JSON.parse(req.query.insumos),
        };
        for (const [index, vacuna] of filtro.insumo.$in.entries()) {
          if (isObjectIdValid(vacuna)) {
            // regresa mongoose.Types.ObjectId(vacuna);
            filtro.insumo.$in[index] = isObjectIdValid(vacuna);
          } else {
            return errorMessage(
              res,
              {message: "Una de las Vacunas para el Reporte no es valida."},
              400
            );
          }
        }
      }

      // Obtener vacunas que tienen objetivo anual
      let objetivosAnualDB = await VacunaInsumo.aggregate()
        .match({
          _id: filtro.insumo ?? {$exists: true},
          categoria: "Vacuna",
          "objetivo_anual.objetivo": {$exists: true},
        })
        .project({
          _id: 1,
          nombre: 1,
          objetivo_anual: 1,
        })
        .sort({nombre: 1})
        .unwind({path: "$objetivo_anual"})
        .match({
          "objetivo_anual.objetivo": {$exists: true},
        })
        .exec();

      if (!objetivosAnualDB || objetivosAnualDB.length === 0) {
        return errorMessage(res, {message: "No hay Vacunas con Objetivo Anual"}, 400);
      }

      filtro.insumo = {
        $in: [...new Set(objetivosAnualDB.map((vac) => vac._id.toString()))].map((idStr) =>
          isObjectIdValid(idStr)
        ),
      };

      // Obtener Aplicaciones Agrupadas por vacuna - mes -> total_aplicaciones; total_embarazadas; [dosis]; [dosis_embarazadas];
      let aplicacionesDB = await VacunaAplicacion.aggregate()
        .match(filtro)
        .group({
          _id: {
            insumo: "$insumo",
            mes: {$month: "$fecha"},
            dosis: "$dosis",
          },
          dosis_aplicaciones: {$sum: 1},
          dosis_embarazadas: {
            $sum: {
              $cond: [{$gt: ["$embarazada_semana", null]}, 1, 0],
            },
          },
        })
        .group({
          _id: {
            insumo: "$_id.insumo",
            mes: "$_id.mes",
          },
          total_aplicaciones: {$sum: "$dosis_aplicaciones"},
          total_embarazadas: {$sum: "$dosis_embarazadas"},
          dosis_arr: {
            $push: {k: {$ifNull: ["$_id.dosis", "S/D"]}, v: "$dosis_aplicaciones"},
          },
          dosis_emb_arr: {
            $push: {k: {$ifNull: ["$_id.dosis", "S/D"]}, v: "$dosis_embarazadas"},
          },
        })
        .project({
          _id: 0,
          insumo: "$_id.insumo",
          mes: "$_id.mes",
          total_aplicaciones: 1,
          total_embarazadas: 1,
          dosis: {$arrayToObject: "$dosis_arr"},
          dosis_embarazadas: {$arrayToObject: "$dosis_emb_arr"},
        })
        .sort({mes: 1})
        .exec();

      // aplicacionesDB -> formato de objeto
      aplicacionesDB = Object.fromEntries(
        aplicacionesDB.map((item) => [`${item.insumo}-${item.mes}`, item])
      );

      // Crear reporteObj BASE con objetivosAnualDB -> con las props finales inicializadas.
      // MASTER KEY -> insumo(id)-dosis-especial
      // y Todas KEY -> insumo(id)-todas
      let reporteObj = {};
      let insumoTodasTemp = {id_vacuna: null, nombre: null, objetivo: 0, definido: null};
      objetivosAnualDB.forEach((objetivo) => {
        // grupo de dosis "todas" cuando cambia la vacuna y despues fuera del bucle (ultimo "todas")
        if (insumoTodasTemp.id_vacuna && insumoTodasTemp.id_vacuna !== objetivo._id.toString()) {
          reporteObj[`${insumoTodasTemp.id_vacuna}-Todas`] = {
            id_vacuna: insumoTodasTemp.id_vacuna,
            Vacuna: insumoTodasTemp.nombre,
            Dosis: "Todas",
            Objetivo: insumoTodasTemp.objetivo,
          };
          createMesColumns({
            obj: reporteObj[`${insumoTodasTemp.id_vacuna}-Todas`],
            aplicacionesDB,
          });
          insumoTodasTemp.objetivo = 0;
          insumoTodasTemp.definido = null;
        }
        // dosis en 0
        reporteObj[
          `${objetivo._id}-${objetivo.objetivo_anual["dosis"]}${objetivo.objetivo_anual["only_embarazadas"] ? "-only_embarazadas" : ""}`
        ] = {
          id_vacuna: objetivo._id.toString(),
          Vacuna: objetivo.nombre,
          Dosis: `${objetivo.objetivo_anual["dosis"]}${objetivo.objetivo_anual["only_embarazadas"] ? " (Embarazadas)" : ""}`,
          Objetivo: objetivo.objetivo_anual["objetivo"],
        };
        createMesColumns({
          obj: reporteObj[
            `${objetivo._id}-${objetivo.objetivo_anual["dosis"]}${objetivo.objetivo_anual["only_embarazadas"] ? "-only_embarazadas" : ""}`
          ],
          objetivo,
          aplicacionesDB,
        });
        insumoTodasTemp.id_vacuna = objetivo._id.toString();
        insumoTodasTemp.nombre = objetivo.nombre;
        if (
          objetivo.objetivo_anual["dosis"] === "Todas" &&
          !objetivo.objetivo_anual["only_embarazadas"]
        ) {
          insumoTodasTemp.objetivo = objetivo.objetivo_anual["objetivo"];
          insumoTodasTemp.definido = true;
        }
        if (!insumoTodasTemp.definido) {
          insumoTodasTemp.objetivo += objetivo.objetivo_anual["only_embarazadas"]
            ? 0
            : objetivo.objetivo_anual["objetivo"];
        }
      });
      // ultimo grupo de dosis "Todas"
      reporteObj[`${insumoTodasTemp.id_vacuna}-Todas`] = {
        id_vacuna: insumoTodasTemp.id_vacuna,
        Vacuna: insumoTodasTemp.nombre,
        Dosis: "Todas",
        Objetivo: insumoTodasTemp.objetivo,
      };
      createMesColumns({
        obj: reporteObj[`${insumoTodasTemp.id_vacuna}-Todas`],
        aplicacionesDB,
      });
      insumoTodasTemp = null;

      // limpiando variable de DB
      objetivosAnualDB = null;
      aplicacionesDB = null;

      return res.status(200).json({
        ok: true,
        reporteObj,
      });
    } catch (err) {
      return errorMessage(res, err, err.code);
    }
  }
);

module.exports = app;
