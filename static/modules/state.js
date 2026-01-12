export const state = {
    sortKey: null,
    sortDirection: 1,
    filters: {},
    isAddMode: false
};

let allFeatures = [];

export function getFeatures() {
    return allFeatures;
}

export function setFeatures(features) {
    allFeatures = features;
}

export function removeFeature(id) {
    allFeatures = allFeatures.filter(f => String(f.id) !== String(id));
}

export function updateFeatureInState(id, newProps) {
    const feature = allFeatures.find(f => String(f.id) === String(id));
    if (feature) {
        Object.assign(feature.properties, newProps);
        return feature;
    }
    return null;
}