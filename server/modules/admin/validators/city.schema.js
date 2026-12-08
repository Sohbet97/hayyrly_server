const yup = require('yup');

const createCitySchema = yup.object({
    name_tm: yup.string().trim().required(),
    name_ru: yup.string().trim().required(),
    name_en: yup.string().trim().required(),
    parent_id: yup.number().integer().nullable(),
});

const updateCitySchema = yup.object({
    name_tm: yup.string().trim(),
    name_ru: yup.string().trim(),
    name_en: yup.string().trim(),
    parent_id: yup.number().integer().nullable(),
});

module.exports = { createCitySchema, updateCitySchema };
