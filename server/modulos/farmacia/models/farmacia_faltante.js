const mongoose = require("mongoose");

const FarmaciaFaltanteSchema = new mongoose.Schema({
  usuario_creador: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Usuario",
    required: [true, "El usuario creador es necesario"],
  },

  fecha: {
    type: Date,
    default: Date.now,
  },
  origen: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Area",
    required: [true, "El Area del faltante es necesaria."],
  },
  paciente: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Paciente",
    required: [true, "El Paciente que solicito es necesario."],
  },
  fecha_prescripcion: {
    type: Date,
  },
  profesional_MP: {
    type: Number,
  },
  profesional_MN: {
    type: Number,
  },

  insumo: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Insumo",
    required: [true, "El Insumo faltante es necesario."],
  },
  cantidad: {
    type: Number,
    required: [true, "La Cantidad solicitada del mismo es necesaria."],
  },
});

// Para busquedas rapidas
FarmaciaFaltanteSchema.index({paciente: 1, fecha: -1});
FarmaciaFaltanteSchema.index({origen: 1, insumo: 1, fecha: -1});
FarmaciaFaltanteSchema.index({origen: 1, fecha: -1});
FarmaciaFaltanteSchema.index({insumo: 1, fecha: -1});
FarmaciaFaltanteSchema.index({fecha: -1, _id: -1});

module.exports = mongoose.model("FarmaciaFaltante", FarmaciaFaltanteSchema, "FarmaciaFaltantes");
