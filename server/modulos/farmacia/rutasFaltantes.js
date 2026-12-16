const express = require("express");

const {verificaToken, verificaArrayPropValue} = require(
  process.env.MAIN_FOLDER + "/middlewares/autenticacion"
);
const {errorMessage} = require(process.env.MAIN_FOLDER + "/tools/errorHandler");
const {isObjectIdValid, dateUTC} = require(process.env.MAIN_FOLDER + "/tools/object");

const FarmaciaFaltante = require("./models/farmacia_faltante");

const app = express();

// ============================
// Mostrar Faltantes por filtro (origen[areas], insumos, paciente) entre fechas.
// ============================
app.get(
  "/farmacia/faltante",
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

      let faltantesDB = await FarmaciaFaltante.aggregate()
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
          pacienteOSocialDB: {
            $ifNull: ["$pacienteDB.oSocial", "$vacio"],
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
        faltantes: faltantesDB,
      });
    } catch (err) {
      return errorMessage(res, err, err.code);
    }
  }
);

// ============================
// Mostrar Faltantes Reportes por filtro (origen[areas], insumos, WIP - paciente) entre fechas.
// mod -> EXCEL (detallado o no detallado) - PDF (detallado o no detallado)
// ============================
app.get(
  "/farmacia/faltante/reporte",
  [
    verificaToken,
    (req, res, next) => {
      req.verificacionArray = [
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
      // para seleccionar el modo => nd = No Detalle || ex = No Excel;
      let modelos = JSON.parse(req.query.mod);

      let filtroIndividual = {};
      if (req.query.areas && req.query.areas !== "[]") {
        filtroIndividual.origen = {
          $in: JSON.parse(req.query.areas),
        };
        for (const [index, area] of filtroIndividual.origen.$in.entries()) {
          // verificar Acceso a las areas.
          if (
            // existe en general/reportes o en general/admin o en entregas
            !(
              req.usuario.farmacia.general?.reportes === 1 ||
              req.usuario.farmacia.general?.admin === 1 ||
              req.usuario.farmacia.entregas?.includes(area)
            )
          ) {
            return errorMessage(res, {message: "Acceso Denegado."}, 401);
          }
          // regresa mongoose.Types.ObjectId(area);
          filtroIndividual.origen.$in[index] = isObjectIdValid(area);
        }
      } else if (!(
        req.usuario.farmacia.general?.reportes === 1 || req.usuario.farmacia.general?.admin === 1
      )) {
        return errorMessage(res, {message: "Acceso Denegado."}, 401);
      }
      if (req.query.insumos && req.query.insumos !== "[]") {
        filtroIndividual.insumo = {
          $in: JSON.parse(req.query.insumos),
        };
        filtroIndividual.insumo.$in.forEach((insumo, index) => {
          // regresa mongoose.Types.ObjectId(area);
          filtroIndividual.insumo.$in[index] = isObjectIdValid(insumo);
        });
      }
      if (req.query.desde) {
        let temp = dateUTC({
          date: req.query.desde,
          hours: "00:00:00.000",
          timezone: req.get("timezoneoffset"),
        });
        if (temp.error) {
          return errorMessage(res, {message: temp.error}, 400);
        }
        (filtroIndividual.fecha ??= {}).$gte = temp;
      }
      if (req.query.hasta) {
        let temp = dateUTC({
          date: req.query.hasta,
          hours: "23:59:59.999",
          timezone: req.get("timezoneoffset"),
        });
        if (temp.error) {
          return errorMessage(res, {message: temp.error}, 400);
        }
        (filtroIndividual.fecha ??= {}).$lte = temp;
      }

      // Total Nominal - Faltantes
      let faltantesDB = FarmaciaFaltante.aggregate().match(filtroIndividual);
      let detallado = null;

      // Detallado
      if (!modelos.nd) {
        // Paciente
        faltantesDB
          .sort({fecha: 1, _id: 1})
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
            pacienteSexoDB: {
              $ifNull: ["$pacienteDB.sexo", "$vacio"],
            },
            pacienteNacionalidadDB: {
              $ifNull: ["$pacienteDB.nacionalidad", "$vacio"],
            },
            pacienteDocTramiteDB: {
              $ifNull: ["$doc_tramite", "$pacienteDB.doc_tramite", "$vacio"],
            },
            pacienteTelefonoDB: {
              $ifNull: ["$pacienteDB.telefono", "$pacienteDB.telefono_alt", "$vacio"],
            },
            pacienteOSocialDB: {
              $ifNull: ["$pacienteDB.oSocial", "$vacio"],
            },
          });

        // Excel Detallado
        if (modelos.ex) {
          // HICLEM
          faltantesDB
            .lookup({
              from: "HistorialClinico",
              localField: "paciente",
              foreignField: "paciente",
              as: "HistorialClinicoDB",
            })
            .unwind({path: "$HistorialClinicoDB", preserveNullAndEmptyArrays: true})
            .addFields({
              prematuroDB: {$ifNull: ["$HistorialClinicoDB.prematuro", "$vacio"]},
              peso_nacer_menor_2500DB: {
                $ifNull: ["$HistorialClinicoDB.peso_nacer_menor_2500", "$vacio"],
              },
              peso_nacer_mayor_3800DB: {
                $ifNull: ["$HistorialClinicoDB.peso_nacer_mayor_3800", "$vacio"],
              },
              inmunodeprimidaDB: {$ifNull: ["$HistorialClinicoDB.inmunodeprimida", "$vacio"]},
              fumaDB: {$ifNull: ["$HistorialClinicoDB.fuma", "$vacio"]},
              riesgoDB: {$ifNull: ["$HistorialClinicoDB.riesgo", "$vacio"]},
              embarazada_semanaDB: {$ifNull: ["$HistorialClinicoDB.embarazada_semana", "$vacio"]},
              puerperaDB: {$ifNull: ["$HistorialClinicoDB.puerpera", "$vacio"]},
              personal_saludDB: {$ifNull: ["$HistorialClinicoDB.personal_salud", "$vacio"]},
              personal_esencialDB: {$ifNull: ["$HistorialClinicoDB.personal_esencial", "$vacio"]},
              // antecedentes_patologicos
              diabetes1DB: {
                $cond: [
                  {
                    $and: [
                      {$isArray: "$HistorialClinicoDB.antecedentes_patologicos"},
                      {
                        $in: [
                          "Diabetes Tipo 1 (DM1)",
                          "$HistorialClinicoDB.antecedentes_patologicos",
                        ],
                      },
                    ],
                  },
                  "true",
                  "$vacio",
                ],
              },
              diabetes2DB: {
                $cond: [
                  {
                    $and: [
                      {$isArray: "$HistorialClinicoDB.antecedentes_patologicos"},
                      {
                        $in: [
                          "Diabetes Tipo 2 (DM2)",
                          "$HistorialClinicoDB.antecedentes_patologicos",
                        ],
                      },
                    ],
                  },
                  "true",
                  "$vacio",
                ],
              },
              dislipidemiaDB: {
                $cond: [
                  {
                    $and: [
                      {$isArray: "$HistorialClinicoDB.antecedentes_patologicos"},
                      {
                        $in: ["Dislipidemia (DSP)", "$HistorialClinicoDB.antecedentes_patologicos"],
                      },
                    ],
                  },
                  "true",
                  "$vacio",
                ],
              },
              celiacaDB: {
                $cond: [
                  {
                    $and: [
                      {$isArray: "$HistorialClinicoDB.antecedentes_patologicos"},
                      {
                        $in: ["Enfermedad Celíaca", "$HistorialClinicoDB.antecedentes_patologicos"],
                      },
                    ],
                  },
                  "true",
                  "$vacio",
                ],
              },
              hipertensionDB: {
                $cond: [
                  {
                    $and: [
                      {$isArray: "$HistorialClinicoDB.antecedentes_patologicos"},
                      {
                        $in: [
                          "Hipertensión Arterial (HTA)",
                          "$HistorialClinicoDB.antecedentes_patologicos",
                        ],
                      },
                    ],
                  },
                  "true",
                  "$vacio",
                ],
              },
              insuficiencia_renalDB: {
                $cond: [
                  {
                    $and: [
                      {$isArray: "$HistorialClinicoDB.antecedentes_patologicos"},
                      {
                        $in: [
                          "Insuficiencia Renal Crónica",
                          "$HistorialClinicoDB.antecedentes_patologicos",
                        ],
                      },
                    ],
                  },
                  "true",
                  "$vacio",
                ],
              },
            })
            // borrar HistorialClinicoDB
            .project({
              HistorialClinicoDB: 0,
            });

          detallado = {
            detalle_faltantes: {
              $push: {
                fecha: {$dateToString: {format: "%Y-%m-%d", date: "$fecha"}},
                pacienteDB: "$pacienteDB",
                pacienteDocDB: "$pacienteDocDB",
                pacienteDocTramiteDB: "$pacienteDocTramiteDB",
                pacienteSexoDB: "$pacienteSexoDB",
                pacienteNacionalidadDB: "$pacienteNacionalidadDB",
                pacienteTelefonoDB: "$pacienteTelefonoDB",
                pacienteOSocialDB: "$pacienteOSocialDB",
                fecha_prescripcion: {
                  $dateToString: {format: "%Y-%m-%d", date: "$fecha_prescripcion"},
                },
                profesional_MP: "$profesional_MP",
                profesional_MN: "$profesional_MN",
                cantidad: "$cantidad",
                // HICLEM
                prematuroDB: "$prematuroDB",
                peso_nacer_menor_2500DB: "$peso_nacer_menor_2500DB",
                peso_nacer_mayor_3800DB: "$peso_nacer_mayor_3800DB",
                inmunodeprimidaDB: "$inmunodeprimidaDB",
                fumaDB: "$fumaDB",
                riesgoDB: "$riesgoDB",
                embarazada_semanaDB: "$embarazada_semanaDB",
                puerperaDB: "$puerperaDB",
                personal_saludDB: "$personal_saludDB",
                personal_esencialDB: "$personal_esencialDB",
                diabetes1DB: "$diabetes1DB",
                diabetes2DB: "$diabetes2DB",
                dislipidemiaDB: "$dislipidemiaDB",
                celiacaDB: "$celiacaDB",
                hipertensionDB: "$hipertensionDB",
                insuficiencia_renalDB: "$insuficiencia_renalDB",
              },
            },
          };
        } else {
          detallado = {
            detalle_faltantes: {
              $push: {
                fecha: {$dateToString: {format: "%Y-%m-%d", date: "$fecha"}},
                pacienteDB: "$pacienteDB",
                pacienteDocDB: "$pacienteDocDB",
                pacienteDocTramiteDB: "$pacienteDocTramiteDB",
                pacienteSexoDB: "$pacienteSexoDB",
                pacienteNacionalidadDB: "$pacienteNacionalidadDB",
                pacienteTelefonoDB: "$pacienteTelefonoDB",
                pacienteOSocialDB: "$pacienteOSocialDB",
                cantidad: "$cantidad",
              },
            },
          };
        }
      }

      faltantesDB
        .group({
          ...{
            _id: {area: "$origen", insumo: "$insumo"},
            total: {$sum: "$cantidad"},
          },
          ...detallado,
        })
        .project({
          _id: 0,
          area: "$_id.area",
          insumo: "$_id.insumo",
          total: 1,
          detalle_faltantes: 1,
        })
        .lookup({
          from: "areas",
          localField: "area",
          foreignField: "_id",
          as: "areaDB",
        })
        .unwind({path: "$areaDB", preserveNullAndEmptyArrays: true})
        .addFields({
          areaDB: {$ifNull: ["$areaDB.area", {$toString: "$area"}]},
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
          categoriaDB: {$ifNull: ["$insumoDB.categoria", "$vacio"]},
        })
        .addFields({
          _id: {$concat: ["$areaDB", "-", "$insumoDB"]},
          total_faltantes: "$total",
        })
        .sort({areaDB: 1, categoriaDB: 1, insumoDB: 1});

      // Excel Detallado
      if (modelos.ex && !modelos.nd) {
        faltantesDB
          // borrar props
          .project({
            total: 0,
            total_faltantes: 0,
            area: 0,
            insumo: 0,
          })
          .unwind({path: "$detalle_faltantes", preserveNullAndEmptyArrays: true})
          .addFields({
            fecha: {$ifNull: ["$detalle_faltantes.fecha", "$noRetornaNada"]},
            pacienteDB: {$ifNull: ["$detalle_faltantes.pacienteDB", "$noRetornaNada"]},
            pacienteDocDB: {$ifNull: ["$detalle_faltantes.pacienteDocDB", "$noRetornaNada"]},
            pacienteDocTramiteDB: {
              $ifNull: ["$detalle_faltantes.pacienteDocTramiteDB", "$noRetornaNada"],
            },
            pacienteSexoDB: {$ifNull: ["$detalle_faltantes.pacienteSexoDB", "$noRetornaNada"]},
            pacienteNacionalidadDB: {
              $ifNull: ["$detalle_faltantes.pacienteNacionalidadDB", "$noRetornaNada"],
            },
            pacienteTelefonoDB: {
              $ifNull: ["$detalle_faltantes.pacienteTelefonoDB", "$noRetornaNada"],
            },
            pacienteOSocialDB: {
              $ifNull: ["$detalle_faltantes.pacienteOSocialDB", "$noRetornaNada"],
            },
            fecha_prescripcion: {
              $ifNull: ["$detalle_faltantes.fecha_prescripcion", "$noRetornaNada"],
            },
            profesional_MP: {$ifNull: ["$detalle_faltantes.profesional_MP", "$noRetornaNada"]},
            profesional_MN: {$ifNull: ["$detalle_faltantes.profesional_MN", "$noRetornaNada"]},
            cantidad: {$ifNull: ["$detalle_faltantes.cantidad", 0]},
            // HICLEM
            prematuroDB: {$ifNull: ["$detalle_faltantes.prematuroDB", "$noRetornaNada"]},
            peso_nacer_menor_2500DB: {
              $ifNull: ["$detalle_faltantes.peso_nacer_menor_2500DB", "$noRetornaNada"],
            },
            peso_nacer_mayor_3800DB: {
              $ifNull: ["$detalle_faltantes.peso_nacer_mayor_3800DB", "$noRetornaNada"],
            },
            inmunodeprimidaDB: {
              $ifNull: ["$detalle_faltantes.inmunodeprimidaDB", "$noRetornaNada"],
            },
            fumaDB: {$ifNull: ["$detalle_faltantes.fumaDB", "$noRetornaNada"]},
            riesgoDB: {$ifNull: ["$detalle_faltantes.riesgoDB", "$noRetornaNada"]},
            embarazada_semanaDB: {
              $ifNull: ["$detalle_faltantes.embarazada_semanaDB", "$noRetornaNada"],
            },
            puerperaDB: {$ifNull: ["$detalle_faltantes.puerperaDB", "$noRetornaNada"]},
            personal_saludDB: {
              $ifNull: ["$detalle_faltantes.personal_saludDB", "$noRetornaNada"],
            },
            personal_esencialDB: {
              $ifNull: ["$detalle_faltantes.personal_esencialDB", "$noRetornaNada"],
            },
            diabetes1DB: {$ifNull: ["$detalle_faltantes.diabetes1DB", "$noRetornaNada"]},
            diabetes2DB: {$ifNull: ["$detalle_faltantes.diabetes2DB", "$noRetornaNada"]},
            dislipidemiaDB: {$ifNull: ["$detalle_faltantes.dislipidemiaDB", "$noRetornaNada"]},
            celiacaDB: {$ifNull: ["$detalle_faltantes.celiacaDB", "$noRetornaNada"]},
            hipertensionDB: {$ifNull: ["$detalle_faltantes.hipertensionDB", "$noRetornaNada"]},
            insuficiencia_renalDB: {
              $ifNull: ["$detalle_faltantes.insuficiencia_renalDB", "$noRetornaNada"],
            },
          })
          // borrar detalle
          .project({
            detalle_faltantes: 0,
          });
      }

      faltantesDB = await faltantesDB.exec();

      // .sort({areaDB: 1, categoriaDB: 1, insumoDB: 1});
      // a.areaDB.localeCompare(b.areaDB) para comparar string
      // b.price - a.price para comparar numeros
      faltantesDB.sort(
        (a, b) =>
          (a.areaDB ?? "").localeCompare(b.areaDB ?? "") ||
          (a.categoriaDB ?? "").localeCompare(b.categoriaDB ?? "") ||
          (a.insumoDB ?? "").localeCompare(b.insumoDB ?? "")
      );

      return res.status(200).json({
        ok: true,
        faltantes: faltantesDB,
      });
    } catch (err) {
      return errorMessage(res, err, err.code);
    }
  }
);

// ============================
// Guardar Faltantes
// ============================
// Se hace en rutas de Entregas

// ============================
// Borrar Faltante
// ============================
app.delete(
  "/farmacia/faltante/:id",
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
      // buscar faltante
      let faltanteDB = await FarmaciaFaltante.findOne({_id: req.params.id}).exec();
      if (!faltanteDB) {
        return errorMessage(res, {message: "Faltante no encontrado."}, 404);
      }

      // comparar permisos (origen)
      if (!(
        req.usuario.farmacia.general?.admin === 1 ||
        req.usuario.farmacia.entregas?.includes(faltanteDB.origen?.toString?.())
      )) {
        return errorMessage(res, {message: "Acceso Denegado."}, 401);
      }

      // comparar permisos (fecha)
      let hoy = new Date().toISOString().slice(0, 10);
      if (!(
        req.usuario.farmacia.general?.admin === 1 ||
        new Date(faltanteDB.fecha).toISOString().slice(0, 10) === hoy
      )) {
        return errorMessage(
          res,
          {
            message: `Actividad no autorizada. La fecha de Carga debe ser ${hoy}`,
          },
          403
        );
      }

      // buscar y borrar
      let faltanteBorrado = await FarmaciaFaltante.findOneAndDelete({_id: req.params.id}).exec();
      if (!faltanteBorrado) {
        return errorMessage(res, {message: "Faltante no encontrado."}, 404);
      }

      // reponder
      return res.json({
        ok: true,
        faltanteBorrado,
      });
    } catch (err) {
      return errorMessage(res, err, err.code);
    }
  }
);

module.exports = app;
