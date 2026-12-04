import definition from "../../data/public-datasets.json";

export const IELTS_ID = definition.defaultId;
export const publicDatasetInfo = definition.datasets;
export const PUBLIC_DATASETS = publicDatasetInfo.map(({ id }) => id);
export const datasetNames = Object.fromEntries(publicDatasetInfo.map(({ id, name }) => [id, name]));
