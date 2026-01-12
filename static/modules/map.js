export const map = L.map('map').setView([0, 0], 2);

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
            document.dispatchEvent(new CustomEvent('map:fullextent'));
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