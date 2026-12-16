const express = require("express");

const {verificaToken, verificaArrayPropValue} = require(
  process.env.MAIN_FOLDER + "/middlewares/autenticacion"
);
const {errorMessage} = require(process.env.MAIN_FOLDER + "/tools/errorHandler");
const {isVacio, isObjectIdValid, dateUTC} = require(process.env.MAIN_FOLDER + "/tools/object");

const {modificarStockInc} = require("./farmaciaHelper");
const InsumoEntrega = require("./models/insumo_entrega");
const FarmaciaFaltante = require("./models/farmacia_faltante");

const app = express();

const listaEntregas = [
  "_id",
  "fecha",
  "origen",
  "retirado",

  "insumos",
  // "insumo",
  // "cantidad",
  // "procedencia",
  // "lote",
  // "vencimiento",
  // "retirado",
  // "recibido",
  // "nombre", (para errores)

  "insumos_faltantes",
  // "insumo",
  // "cantidad",

  // entrega
  "profesional",
  "paciente",
  "doc_tramite",
  "oSocial",
  "oSocialNumero",
  "fecha_prescripcion",
  "accion_terapeutica",
  "profesional_MP",
  "profesional_MN",
];

// ============================
// Mostrar Entregas por filtro (origen[areas], insumos, procedencias, paciente) entre fechas.
// ============================
app.get(
  "/farmacia/entrega",
  [
    verificaToken,
    (req, res, next) => {
      req.verificacionArray = [
        {prop: "historial_clinico", value: 1},
        {prop: "farmacia.entregas"},
        {prop: "farmacia.general.reportes", value: 1},
        {prop: "farmacia.general.admin", value: 1},
      ];
      next();
    },
    verificaArrayPropValue,
  ],
  async (req, res) => {
    try {
      let filtro = {};
      if (req.query.areas && req.query.areas !== "[]") {
        filtro.origen = {
          $in: JSON.parse(req.query.areas),
        };
        for (const [index, area] of filtro.origen.$in.entries()) {
          // regresa mongoose.Types.ObjectId(area);
          filtro.origen.$in[index] = isObjectIdValid(area);
        }
      }
      if (req.query.insumos && req.query.insumos !== "[]") {
        filtro.insumo = {
          $in: JSON.parse(req.query.insumos),
        };
        filtro.insumo.$in.forEach((insumo, index) => {
          // regresa mongoose.Types.ObjectId(area);
          filtro.insumo.$in[index] = isObjectIdValid(insumo);
        });
      }
      if (req.query.procedencias && req.query.procedencias !== "[]") {
        filtro.procedencia = {
          $in: JSON.parse(req.query.procedencias),
        };
      }
      if (req.query.desde) {
        let temp = dateUTC({
          date: req.query.desde,
          hours: "00:00:00.000",
        });
        if (temp.error) {
          return errorMessage(res, {message: temp.error}, 400);
        }
        (filtro.fecha ??= {}).$gte = temp;
      }
      if (req.query.hasta) {
        let temp = dateUTC({
          date: req.query.hasta,
          hours: "23:59:59.999",
        });
        if (temp.error) {
          return errorMessage(res, {message: temp.error}, 400);
        }
        (filtro.fecha ??= {}).$lte = temp;
      }
      if (req.query.paciente) {
        filtro.paciente = isObjectIdValid(req.query.paciente);
      }

      let entregasDB = await InsumoEntrega.aggregate()
        .match(filtro)
        .sort({fecha: -1, _id: -1})
        // para paginacion usar aca -> .skip() y .limit()
        .lookup({
          from: "areas",
          localField: "origen",
          foreignField: "_id",
          as: "origenDB",
        })
        .unwind({path: "$origenDB", preserveNullAndEmptyArrays: true})
        .addFields({
          origenDB: {$ifNull: ["$origenDB.area", {$toString: "$origen"}]},
        })
        .lookup({
          from: "pacientes",
          localField: "paciente",
          foreignField: "_id",
          as: "pacienteDB",
        })
        .unwind({path: "$pacienteDB", preserveNullAndEmptyArrays: true})
        .addFields({
          pacienteDB: {
            $ifNull: [
              {$concat: ["$pacienteDB.apellido", ", ", "$pacienteDB.nombre"]},
              "$pacienteDB.ps_id",
              {$toString: "$paciente"},
            ],
          },
          pacienteDocDB: {
            $ifNull: [
              {
                $concat: ["$pacienteDB.tipo_doc", " ", "$pacienteDB.documento"],
              },
              {
                $concat: ["Resp ", "$pacienteDB.doc_responsable"],
              },
              "$vacio",
            ],
          },
          pacienteDocTramiteDB: {
            $ifNull: ["$doc_tramite", "$pacienteDB.doc_tramite", "$vacio"],
          },
          pacienteTelefonoDB: {
            $ifNull: ["$pacienteDB.telefono", "$pacienteDB.telefono_alt", "$vacio"],
          },
        })
        .lookup({
          from: "Insumos",
          localField: "insumo",
          foreignField: "_id",
          as: "insumoDB",
        })
        .unwind({path: "$insumoDB", preserveNullAndEmptyArrays: true})
        .addFields({
          insumoDB: {$ifNull: ["$insumoDB.nombre", {$toString: "$insumo"}]},
          categoriaDB: {
            $ifNull: ["$insumoDB.categoria", "$vacio"],
          },
        });

      return res.status(200).json({
        ok: true,
        entregas: entregasDB,
      });
    } catch (err) {
      return errorMessage(res, err, err.code);
    }
  }
);

// ============================
// Guardar Entrega
// ============================
app.put(
  "/farmacia/entrega",
  [
    verificaToken,
    (req, res, next) => {
      req.verificacionArray = [
        {prop: "farmacia.entregas"},
        {prop: "farmacia.general.admin", value: 1},
      ];
      next();
    },
    verificaArrayPropValue,
  ],
  async (req, res) => {
    try {
      let body = isVacio({
        dato: req.body,
        pickDato: listaEntregas,
      });
      if (body.vacio === true) {
        return errorMessage(res, {message: "No se envió ningún dato."}, 412);
      }
      body = body.dato;

      if (
        // verificar que sea admin o que "origen" sea de sus entregas.
        !(
          req.usuario.farmacia.general?.admin === 1 ||
          req.usuario.farmacia.entregas?.includes(body.origen)
        )
      ) {
        return errorMessage(res, {message: "Acceso Denegado."}, 401);
      }

      let errors = [];
      body.retirado = new Date();
      body.usuario_creador = req.usuario.id;

      // recorrer array de insumos (entregas)
      for (const entrega of Array.isArray(body.insumos) ? body.insumos : []) {
        let stockDB = await modificarStockInc(
          body.origen,
          entrega.insumo,
          entrega.cantidad,
          "resta"
        );

        if (!stockDB || stockDB?.err) {
          // stock error...
          errors.push({
            message: `${entrega.insumo?.insumoDB} - Modificar Stock - ${
              stockDB?.err ?? "No contemplado"
            }.`,
            type: "Modificar Stock",
          });
        } else {
          // stock modificado (guarda entrega)
          try {
            await new InsumoEntrega({
              ...body,
              insumo: entrega.insumo.insumo,
              procedencia: entrega.insumo.procedencia,
              lote: entrega.insumo.lote,
              vencimiento: entrega.insumo.vencimiento,
              cantidad: entrega.cantidad,
            }).save();
          } catch (error) {
            errors.push({
              message: `${entrega.insumo?.insumoDB} - Guardar Entrega Error`,
              type: "Guardar Entrega",
              error: error.message,
            });
          }
        }
      }

      // recorrer array de insumos_faltantes
      for (const faltante of Array.isArray(body.insumos_faltantes) ? body.insumos_faltantes : []) {
        // guarda faltante
        try {
          await new FarmaciaFaltante({
            usuario_creador: body.usuario_creador,
            fecha: new Date(),
            origen: body.origen,
            paciente: body.paciente,
            fecha_prescripcion: body.fecha_prescripcion,
            profesional_MP: body.profesional_MP,
            profesional_MN: body.profesional_MN,
            insumo: faltante.insumo,
            cantidad: faltante.cantidad,
          }).save();
        } catch (error) {
          errors.push({
            message: `${faltante.insumo?.insumoDB} - Guardar Faltante Error`,
            type: "Guardar Faltante",
            error: error.message,
          });
        }
      }

      return res.status(errors.length > 0 ? 500 : 201).json({
        ok: errors.length > 0 ? false : true,
        entrega: body.retirado,
        err: {
          errors,
        },
      });
    } catch (err) {
      return errorMessage(res, err, err.code);
    }
  }
);

// ============================
// Borrar Entrega
// ============================
app.delete(
  "/farmacia/entrega/:id",
  [
    verificaToken,
    (req, res, next) => {
      req.verificacionArray = [
        {prop: "farmacia.entregas"},
        {prop: "farmacia.general.admin", value: 1},
      ];
      next();
    },
    verificaArrayPropValue,
  ],
  async (req, res) => {
    try {
      // buscar entrega
      let entregaDB = await InsumoEntrega.findOne({_id: req.params.id}).exec();
      if (!entregaDB) {
        return errorMessage(res, {message: "Entrega no encontrada."}, 404);
      }

      // comparar permisos (origen)
      if (!(
        req.usuario.farmacia.general?.admin === 1 ||
        req.usuario.farmacia.entregas?.includes(entregaDB.origen?.toString?.())
      )) {
        return errorMessage(res, {message: "Acceso Denegado."}, 401);
      }

      // comparar permisos (fecha)
      let hoy = new Date().toISOString().slice(0, 10);
      if (!(
        req.usuario.farmacia.general?.admin === 1 ||
        new Date(entregaDB.retirado).toISOString().slice(0, 10) === hoy
      )) {
        return errorMessage(
          res,
          {
            message: `Actividad no autorizada. La fecha de Carga debe ser ${hoy}`,
          },
          403
        );
      }

      // recuperar stock
      if (entregaDB.retirado) {
        let stockDB = await modificarStockInc(
          entregaDB.origen,
          {
            insumo: entregaDB.insumo,
            procedencia: entregaDB.procedencia,
            lote: entregaDB.lote,
            vencimiento: entregaDB.vencimiento,
          },
          entregaDB.cantidad
        );
        // si hay un error Salir
        if (!stockDB || stockDB?.err) {
          return errorMessage(
            res,
            {message: "Problemas con recuperar el Stock (Base de Datos)."},
            507
          );
        }
      }

      // buscar y borrar
      let entregaBorrada = await InsumoEntrega.findOneAndDelete({_id: req.params.id}).exec();
      if (!entregaBorrada) {
        return errorMessage(res, {message: "Entrega no encontrada."}, 404);
      }

      // reponder
      return res.json({
        ok: true,
        entregaBorrada,
      });
    } catch (err) {
      return errorMessage(res, err, err.code);
    }
  }
);

module.exports = app;
