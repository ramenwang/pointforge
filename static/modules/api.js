export async function fetchFeatures() {
    const response = await fetch('/api/features');
    return await response.json();
}

export async function uploadFileApi(formData) {
    return await fetch('/api/upload', {
        method: 'POST',
        body: formData
    });
}

export async function updateFeatureApi(id, properties) {
    return await fetch(`/api/features/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ properties })
    });
}

export async function deleteFeatureApi(id) {
    return await fetch(`/api/features/${id}`, {
        method: 'DELETE'
    });
}

export async function addPointApi(lat, lng, properties) {
    return await fetch('/api/features/point', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lat, lng, properties })
    });
}

export async function clearFeaturesApi() {
    return await fetch('/api/features', { method: 'DELETE' });
}