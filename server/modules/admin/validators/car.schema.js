const yup = require('yup');

const markaCreateSchema = yup.object({
    name: yup.string().trim().required(),
});

const markaUpdateSchema = yup.object({
    name: yup.string().trim(),
});

const carModelCreateSchema = yup.object({
    marka_id: yup.number().integer().required(),
    name: yup.string().trim().required(),
});

const carModelUpdateSchema = yup.object({
    marka_id: yup.number().integer(),
    name: yup.string().trim(),
});

module.exports = { markaCreateSchema, markaUpdateSchema, carModelCreateSchema, carModelUpdateSchema };
