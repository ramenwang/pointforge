import { map } from './map.js';
import { state, getFeatures, updateFeatureInState, removeFeature } from './state.js';
import { toggleLoader } from './loader.js';
import { updateFeatureApi, deleteFeatureApi } from './api.js';

let geoJsonLayer;
let debounceTimer;

// Helper: Process data (Filter & Sort)
function getProcessedFeatures() {
    let result = [...getFeatures()];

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

export async function updateView() {
    toggleLoader(true);
    await new Promise(resolve => setTimeout(resolve, 50));

    try {
        const features = getProcessedFeatures();
        renderData(features);
    } finally {
        toggleLoader(false);
    }
}

export function debounceUpdate() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(updateView, 500);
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

// Handle Full Extent Click (from map.js event)
document.addEventListener('map:fullextent', () => {
    if (geoJsonLayer && geoJsonLayer.getLayers().length > 0) {
        map.fitBounds(geoJsonLayer.getBounds());
    }
});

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

// Expose to window for popup buttons
window.saveAttribute = async function(id) {
    const container = document.getElementById(`form-${id}`);
    const inputs = container.querySelectorAll('.popup-input');
    const newProps = {};
    
    inputs.forEach(input => {
        newProps[input.dataset.key] = input.value;
    });
    
    toggleLoader(true);

    try {
        const res = await updateFeatureApi(id, newProps);
        
        if (res.ok) {
            // Update local state without reloading map
            const feature = updateFeatureInState(id, newProps);
            if (feature) {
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

window.deleteFeature = async function(id) {
    if (!confirm("Are you sure you want to delete this point?")) return;

    toggleLoader(true);

    try {
        const res = await deleteFeatureApi(id);

        if (res.ok) {
            // Remove from local state
            removeFeature(id);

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

function renderTable(features) {
    const thead = document.querySelector('#attrTable thead');
    const tbody = document.querySelector('#attrTable tbody');
    
    // 1. Collect all unique keys from ALL features (to maintain schema)
    const allKeys = new Set();
    getFeatures().forEach(f => {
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
    if (geoJsonLayer) {
        geoJsonLayer.eachLayer(layer => {
            if (String(layer.feature.id) === String(id)) {
                map.fitBounds(layer.getBounds ? layer.getBounds() : L.latLngBounds([layer.getLatLng()]));
                layer.openPopup();
            }
        });
    }
};

export function clearUI() {
    if (geoJsonLayer) {
        map.removeLayer(geoJsonLayer);
        geoJsonLayer = null;
    }
    document.querySelector('#attrTable thead').innerHTML = '';
    document.querySelector('#attrTable tbody').innerHTML = '';
}