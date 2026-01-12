import { setupLoader, toggleLoader } from './modules/loader.js';
import { map } from './modules/map.js';
import { state, setFeatures, getFeatures } from './modules/state.js';
import { fetchFeatures, uploadFileApi, addPointApi, clearFeaturesApi } from './modules/api.js';
import { updateView, debounceUpdate, clearUI } from './modules/ui.js';

// Initialize Loader
setupLoader();

// Load Data
async function loadFeatures() {
    toggleLoader(true);
    try {
        const data = await fetchFeatures();
        setFeatures(data.features);
        await updateView();
    } catch (err) {
        console.error(err);
        toggleLoader(false);
    }
}

// Upload Handler
document.getElementById('fileInput').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    // Clear Map, Table, and State before upload
    clearUI();
    setFeatures([]);
    state.sortKey = null;
    state.filters = {};

    toggleLoader(true);
    await new Promise(resolve => setTimeout(resolve, 50));

    const formData = new FormData();
    formData.append('file', file);

    try {
        const res = await uploadFileApi(formData);

        if (res.ok) {
            await loadFeatures();
            e.target.value = ''; // Reset input
        } else {
            const err = await res.json();
            alert("Upload failed: " + (err.detail || "Unknown error"));
        }
    } catch (err) {
        console.error(err);
        alert("An error occurred during upload.");
    } finally {
        toggleLoader(false);
    }
});

// Download Handler
document.getElementById('btnDownload').addEventListener('click', () => {
    window.location.href = '/api/download';
});

// Clean Canvas Handler
document.getElementById('btnClear').addEventListener('click', async () => {
    if (!confirm("Are you sure you want to clear all data/modifications before saving (downloading) to local?")) return;

    toggleLoader(true);
    try {
        await clearFeaturesApi();
        clearUI();
        setFeatures([]);
        state.sortKey = null;
        state.filters = {};
        
        const fileInput = document.getElementById('fileInput');
        if (fileInput) fileInput.value = '';

        map.setView([0, 0], 2);
    } catch (err) {
        console.error(err);
        alert("An error occurred while clearing.");
    } finally {
        toggleLoader(false);
    }
});

// Export Excel Handler
document.getElementById('btnExportExcel').addEventListener('click', () => {
    window.location.href = '/api/export/csv';
});

// Sort & Filter Handlers (Global Window functions for HTML attributes)
window.handleSort = (key) => {
    if (state.sortKey === key) {
        state.sortDirection *= -1;
    } else {
        state.sortKey = key;
        state.sortDirection = 1;
    }
    updateView();
};

window.handleFilter = (input, key) => {
    state.filters[key] = input.value;
    debounceUpdate();
};

// Search Handler
document.getElementById('searchInput').addEventListener('input', (e) => {
    debounceUpdate();
});

// Add Point Logic
document.getElementById('btnAddMode').addEventListener('click', () => {
    state.isAddMode = !state.isAddMode;
    const status = document.getElementById('modeStatus');
    const btn = document.getElementById('btnAddMode');
    
    if (state.isAddMode) {
        status.innerText = "Mode: Click map to add point";
        status.classList.add("text-danger");
        map.getContainer().style.cursor = "crosshair";
        btn.classList.replace('btn-primary', 'btn-danger');
    } else {
        status.innerText = "Mode: View";
        status.classList.remove("text-danger");
        map.getContainer().style.cursor = "";
        btn.classList.replace('btn-danger', 'btn-primary');
    }
});

map.on('click', async (e) => {
    if (!state.isAddMode) return;

    const name = prompt("Enter name for new point:", "New Point");
    if (name === null) return; // Cancelled

    toggleLoader(true);
    try {
        await addPointApi(e.latlng.lat, e.latlng.lng, { name: name });
        await loadFeatures();
    } catch (err) {
        console.error(err);
        toggleLoader(false);
    }
});

// Handle Page Exit/Refresh Warning
window.addEventListener('beforeunload', (e) => {
    if (getFeatures().length > 0) {
        e.preventDefault();
        e.returnValue = '';
    }
});

// Initial Load
(async function init() {
    // Clear server memory on startup to ensure clean canvas
    try {
        await clearFeaturesApi();
    } catch (e) {
        console.error(e);
    }
    await loadFeatures();
})();
