// Loader Setup
function setupLoader() {
    if (!document.body) {
        document.addEventListener('DOMContentLoaded', setupLoader);
        return;
    }
    if (document.getElementById('loader-overlay')) return;

    const style = document.createElement('style');
    style.innerHTML = `
        #loader-overlay {
            position: fixed; top: 0; left: 0; width: 100%; height: 100%;
            background: rgba(0,0,0,0.5); z-index: 9999;
            display: none; justify-content: center; align-items: center;
        }
        .spinner {
            width: 50px; height: 50px;
            border: 5px solid #f3f3f3; border-top: 5px solid #3498db;
            border-radius: 50%; animation: spin 1s linear infinite;
        }
        @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
    `;
    document.head.appendChild(style);
    const div = document.createElement('div');
    div.id = 'loader-overlay';
    div.innerHTML = '<div class="spinner"></div>';
    document.body.appendChild(div);
}
function toggleLoader(show) {
    const el = document.getElementById('loader-overlay');
    if (el) el.style.display = show ? 'flex' : 'none';
}
setupLoader();

// 1. Initialize Map
const map = L.map('map').setView([0, 0], 2);

const darkLayer = L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>'
});

const lightLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
});

const satelliteLayer = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community'
});

lightLayer.addTo(map);

L.control.layers({ "Light Mode": lightLayer, "Dark Mode": darkLayer, "Satellite": satelliteLayer }, null, { position: 'bottomright' }).addTo(map);

// Full Extent Control
const FullExtentControl = L.Control.extend({
    options: { position: 'bottomright' },
    onAdd: function (map) {
        const container = L.DomUtil.create('div', 'leaflet-bar leaflet-control');
        const link = L.DomUtil.create('a', '', container);
        link.href = '#';
        link.title = 'Zoom to Full Extent';
        link.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" stroke="black" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>`;
        link.style.display = 'flex';
        link.style.alignItems = 'center';
        link.style.justifyContent = 'center';
        
        L.DomEvent.on(link, 'click', function(e) {
            L.DomEvent.stop(e);
            if (geoJsonLayer && geoJsonLayer.getLayers().length > 0) {
                map.fitBounds(geoJsonLayer.getBounds());
            }
        });
        
        return container;
    }
});
map.addControl(new FullExtentControl());

// Coordinate Display
const coordDisplay = document.createElement('div');
coordDisplay.style.cssText = `
    position: absolute;
    bottom: 25px;
    left: 50%;
    transform: translateX(-50%);
    background-color: rgba(33, 37, 41, 0.85);
    color: #e9ecef;
    padding: 5px 15px;
    border-radius: 20px;
    font-size: 0.9rem;
    font-family: monospace;
    z-index: 1000;
    pointer-events: none;
    display: none;
    border: 1px solid #495057;
    box-shadow: 0 2px 4px rgba(0,0,0,0.3);
`;
document.getElementById('map').appendChild(coordDisplay);

map.on('mousemove', (e) => {
    coordDisplay.style.display = 'block';
    const { lat, lng } = e.latlng;
    coordDisplay.innerText = `Lat: ${lat.toFixed(5)} | Lng: ${lng.toFixed(5)}`;
});

map.on('mouseout', () => {
    coordDisplay.style.display = 'none';
});

let geoJsonLayer;
let isAddMode = false;
let allFeatures = [];
const state = {
    sortKey: null,
    sortDirection: 1,
    filters: {}
};

// Helper: Process data (Filter & Sort)
function getProcessedFeatures() {
    let result = [...allFeatures];

    // 1. Global Search
    const searchInput = document.getElementById('searchInput');
    const globalTerm = searchInput ? searchInput.value.toLowerCase() : '';
    if (globalTerm) {
        result = result.filter(f => {
            const props = f.properties || {};
            return Object.values(props).some(val => 
                String(val).toLowerCase().includes(globalTerm)
            );
        });
    }

    // 2. Column Filters
    Object.keys(state.filters).forEach(key => {
        const term = state.filters[key].toLowerCase();
        if (term) {
            result = result.filter(f => {
                const val = f.properties[key];
                return String(val || '').toLowerCase().includes(term);
            });
        }
    });

    // 3. Sort
    if (state.sortKey) {
        result.sort((a, b) => {
            const valA = a.properties[state.sortKey];
            const valB = b.properties[state.sortKey];
            
            if (valA == null && valB == null) return 0;
            if (valA == null) return 1;
            if (valB == null) return -1;

            const numA = parseFloat(valA);
            const numB = parseFloat(valB);
            if (!isNaN(numA) && !isNaN(numB)) return (numA - numB) * state.sortDirection;

            const strA = String(valA).toLowerCase();
            const strB = String(valB).toLowerCase();
            if (strA < strB) return -1 * state.sortDirection;
            if (strA > strB) return 1 * state.sortDirection;
            return 0;
        });
    }
    return result;
}

// 2. Fetch and Render Data
async function loadFeatures() {
    toggleLoader(true);
    try {
        const response = await fetch('/api/features');
        const data = await response.json();
        allFeatures = data.features;
        await updateView();
    } catch (err) {
        console.error(err);
        toggleLoader(false);
    }
}

let debounceTimer;

async function updateView() {
    toggleLoader(true);
    await new Promise(resolve => setTimeout(resolve, 50));

    try {
        const features = getProcessedFeatures();
        renderData(features);
    } finally {
        toggleLoader(false);
    }
}

function renderData(features) {
    // Clear existing layer
    if (geoJsonLayer) map.removeLayer(geoJsonLayer);

    // Add new layer
    geoJsonLayer = L.geoJSON(features, {
        onEachFeature: onEachFeature,
        pointToLayer: function (feature, latlng) {
            return L.circleMarker(latlng, {
                radius: 8,
                fillColor: "#ff7800",
                color: "#fff",
                weight: 1,
                opacity: 1,
                fillOpacity: 0.8
            });
        }
    }).addTo(map);

    // Fit bounds if there is data
    if (features.length > 0) {
        map.fitBounds(geoJsonLayer.getBounds());
    }

    renderTable(features);
}

// 3. Handle Feature Interaction (Popup & Edit)
function onEachFeature(feature, layer) {
    const props = feature.properties || {};
    const id = feature.id;
    
    // Generate inputs for all properties
    let inputsHtml = `<div id="form-${id}">`;
    const keys = Object.keys(props).sort();
    
    if (keys.length === 0) {
        inputsHtml += '<em>No attributes</em><br>';
    } else {
        keys.forEach(key => {
            inputsHtml += `
                <div class="d-flex align-items-center mb-1">
                    <label class="fw-bold me-2" style="font-size: 0.8rem; min-width: 80px;">${key}:</label>
                    <input type="text" data-key="${key}" value="${props[key] || ''}" class="form-control form-control-sm popup-input">
                </div>
            `;
        });
    }
    inputsHtml += '</div>';

    const popupContent = `
        <div style="max-height: 300px; overflow-y: auto;">
            <strong>ID:</strong> ${id.substring(0, 8)}...<br>
            ${inputsHtml}
            <div class="mt-2">
            <button onclick="saveAttribute('${id}')" class="btn btn-sm btn-success">Save</button>
            <button onclick="deleteFeature('${id}')" class="btn btn-sm btn-danger">Delete</button>
            </div>
        </div>
    `;
    layer.bindPopup(popupContent, {
        minWidth: 400,
        maxWidth: 600
    });
}

// 4. Save Attribute Changes
window.saveAttribute = async function(id) {
    const container = document.getElementById(`form-${id}`);
    const inputs = container.querySelectorAll('.popup-input');
    const newProps = {};
    
    inputs.forEach(input => {
        newProps[input.dataset.key] = input.value;
    });
    
    toggleLoader(true);

    try {
        const res = await fetch(`/api/features/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                properties: newProps
            })
        });
        
        if (res.ok) {
            // Update local state without reloading map
            const feature = allFeatures.find(f => String(f.id) === String(id));
            if (feature) {
                Object.assign(feature.properties, newProps);

                // Update specific layer popup
                if (geoJsonLayer) {
                    geoJsonLayer.eachLayer(layer => {
                        if (String(layer.feature.id) === String(id)) {
                            layer.feature.properties = feature.properties;
                            onEachFeature(layer.feature, layer);
                        }
                    });
                }
                // Refresh table only
                renderTable(getProcessedFeatures());
            }
            map.closePopup();
        } else {
            alert("Failed to save changes.");
        }
    } catch (err) {
        console.error(err);
        alert("An error occurred while saving.");
    } finally {
        toggleLoader(false);
    }
};

// Handle Feature Deletion
window.deleteFeature = async function(id) {
    if (!confirm("Are you sure you want to delete this point?")) return;

    toggleLoader(true);

    try {
        const res = await fetch(`/api/features/${id}`, {
            method: 'DELETE'
        });

        if (res.ok) {
            // Remove from local state
            allFeatures = allFeatures.filter(f => String(f.id) !== String(id));

            // Remove from map layer
            if (geoJsonLayer) {
                geoJsonLayer.eachLayer(layer => {
                    if (String(layer.feature.id) === String(id)) {
                        geoJsonLayer.removeLayer(layer);
                    }
                });
            }

            // Refresh table
            renderTable(getProcessedFeatures());
            map.closePopup();
        } else {
            alert("Failed to delete feature.");
        }
    } catch (err) {
        console.error(err);
        alert("An error occurred while deleting.");
    } finally {
        toggleLoader(false);
    }
};

// 5. Render Attribute Table
function renderTable(features) {
    const thead = document.querySelector('#attrTable thead');
    const tbody = document.querySelector('#attrTable tbody');
    
    // 1. Collect all unique keys from ALL features (to maintain schema)
    const allKeys = new Set();
    allFeatures.forEach(f => {
        if (f.properties) {
            Object.keys(f.properties).forEach(k => allKeys.add(k));
        }
    });
    const sortedKeys = Array.from(allKeys).sort();

    // 2. Build Header (Only if changed to preserve focus)
    const currentHeaders = Array.from(thead.querySelectorAll('th[data-key]')).map(th => th.dataset.key);
    const headersChanged = JSON.stringify(currentHeaders) !== JSON.stringify(sortedKeys);

    if (headersChanged || thead.innerHTML.trim() === '') {
        let headerRow = '<tr><th>Action</th>';
        let filterRow = '<tr><th></th>';
        
        sortedKeys.forEach(key => {
            // Sort Header
            headerRow += `<th data-key="${key}" style="cursor:pointer; user-select:none;" onclick="handleSort('${key}')">
                ${key} <span id="sort-${key}"></span>
            </th>`;
            
            // Filter Input
            const val = state.filters[key] || '';
            filterRow += `<th>
                <input type="text" class="form-control form-control-sm" 
                       value="${val}" 
                       oninput="handleFilter(this, '${key}')" 
                       onclick="event.stopPropagation()"
                       placeholder="Filter...">
            </th>`;
        });
        headerRow += '</tr>';
        filterRow += '</tr>';
        thead.innerHTML = headerRow + filterRow;
    }

    // Update Sort Icons
    sortedKeys.forEach(key => {
        const icon = document.getElementById(`sort-${key}`);
        if (icon) icon.innerHTML = state.sortKey === key ? (state.sortDirection === 1 ? ' ▲' : ' ▼') : '';
    });

    // 3. Build Body
    tbody.innerHTML = '';

    features.forEach(f => {
        const tr = document.createElement('tr');
        let rowHtml = `
            <td>
                <div class="d-flex gap-1">
                    <button class="btn btn-sm btn-info" onclick="zoomTo('${f.id}')">View</button>
                    <button class="btn btn-sm btn-danger" onclick="deleteFeature('${f.id}')">Del</button>
                </div>
            </td>
        `;
        
        sortedKeys.forEach(key => {
            const val = f.properties[key] !== undefined ? f.properties[key] : '';
            let displayVal = String(val);
            if (displayVal.length > 10) {
                displayVal = displayVal.substring(0, 10) + '...';
            }
            const titleVal = String(val).replace(/"/g, '&quot;');
            rowHtml += `<td title="${titleVal}">${displayVal}</td>`;
        });

        tr.innerHTML = rowHtml;
        tbody.appendChild(tr);
    });
}

// Helper to zoom to feature from table
window.zoomTo = function(id) {
    geoJsonLayer.eachLayer(layer => {
        if (String(layer.feature.id) === String(id)) {
            map.fitBounds(layer.getBounds ? layer.getBounds() : L.latLngBounds([layer.getLatLng()]));
            layer.openPopup();
        }
    });
};

// 6. Upload Handler
document.getElementById('fileInput').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    // Clear Map, Table, and State before upload
    if (geoJsonLayer) {
        map.removeLayer(geoJsonLayer);
        geoJsonLayer = null;
    }
    allFeatures = [];
    state.sortKey = null;
    state.filters = {};
    document.querySelector('#attrTable thead').innerHTML = '';
    document.querySelector('#attrTable tbody').innerHTML = '';

    toggleLoader(true);

    await new Promise(resolve => setTimeout(resolve, 50)); // Allow UI to render

    const formData = new FormData();
    formData.append('file', file);

    try {
        const res = await fetch('/api/upload', {
            method: 'POST',
            body: formData
        });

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

// 7. Download Handler
document.getElementById('btnDownload').addEventListener('click', () => {
    window.location.href = '/api/download';
});

// Clean Canvas Handler
document.getElementById('btnClear').addEventListener('click', async () => {
    if (!confirm("Are you sure you want to clear all data/modifications before saving (downloading) to local?")) return;

    toggleLoader(true);
    try {
        await fetch('/api/features', { method: 'DELETE' });

        if (geoJsonLayer) {
            map.removeLayer(geoJsonLayer);
            geoJsonLayer = null;
        }
        allFeatures = [];
        state.sortKey = null;
        state.filters = {};
        document.querySelector('#attrTable thead').innerHTML = '';
        document.querySelector('#attrTable tbody').innerHTML = '';
        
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

// Sort & Filter Handlers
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

function debounceUpdate() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(updateView, 500);
}

// 8. Add Point Logic
document.getElementById('btnAddMode').addEventListener('click', () => {
    isAddMode = !isAddMode;
    const status = document.getElementById('modeStatus');
    const btn = document.getElementById('btnAddMode');
    
    if (isAddMode) {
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
    if (!isAddMode) return;

    const name = prompt("Enter name for new point:", "New Point");
    if (name === null) return; // Cancelled

    toggleLoader(true);
    try {
        await fetch('/api/features/point', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                lat: e.latlng.lat,
                lng: e.latlng.lng,
                properties: { name: name }
            })
        });

        await loadFeatures();
    } catch (err) {
        console.error(err);
        toggleLoader(false);
    }
});

// 9. Handle Page Exit/Refresh Warning
window.addEventListener('beforeunload', (e) => {
    if (allFeatures.length > 0) {
        e.preventDefault();
        e.returnValue = '';
    }
});

// Initial Load
(async function init() {
    // Clear server memory on startup to ensure clean canvas
    try {
        await fetch('/api/features', { method: 'DELETE' });
    } catch (e) {
        console.error(e);
    }
    await loadFeatures();
})();
