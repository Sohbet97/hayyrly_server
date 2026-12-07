const yup = require('yup');

const serviceCreateSchema = yup.object({
    name_tm: yup.string().trim().required(),
    name_ru: yup.string().trim().required(),
    name_en: yup.string().trim().required(),
    emoji: yup.string().trim(),
});

const serviceUpdateSchema = yup.object({
    name_tm: yup.string().trim(),
    name_ru: yup.string().trim(),
    name_en: yup.string().trim(),
    emoji: yup.string().trim(),
});

module.exports = { serviceCreateSchema, serviceUpdateSchema };
