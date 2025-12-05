// ============================================
// GESTURE FLIGHT TRACKER - MAIN SCRIPT
// ============================================

// DOM Elements
const webcam = document.getElementById('webcam');
const handCanvas = document.getElementById('handCanvas');
const cameraOverlay = document.getElementById('cameraOverlay');
const gestureStatus = document.getElementById('gestureStatus');
const currentGestureDisplay = document.getElementById('currentGesture');
const flightList = document.getElementById('flightList');
const flightDetails = document.getElementById('flightDetails');
const loadingIndicator = document.getElementById('loadingIndicator');
const gestureFeedback = document.getElementById('gestureFeedback');
const activityLog = document.getElementById('activityLog');
const airportSelect = document.getElementById('airportSelect');
const pageInfo = document.getElementById('pageInfo');
const prevPageBtn = document.getElementById('prevPage');
const nextPageBtn = document.getElementById('nextPage');
const listViewBtn = document.getElementById('listViewBtn');
const mapViewBtn = document.getElementById('mapViewBtn');
const mapContainer = document.getElementById('mapContainer');
const flightListContainer = document.getElementById('flightListContainer');

// Canvas context
const canvasCtx = handCanvas.getContext('2d');

// State
let currentPage = 1;
const flightsPerPage = 8;
let allFlights = [];
let selectedFlightIndex = -1;
let highlightedFlightIndex = 0;
let isMapView = false;
let lastGesture = null;
let gestureDebounce = false;
let handsInstance = null;
let mapZoomLevel = 1; // Zoom level for map (0.5 to 3)

// ============================================
// FLIGHT DATA - Using OpenSky Network API (real data)
// ============================================

// OpenSky API credentials (embedded in URL for CORS proxy compatibility)
const OPENSKY_CLIENT_ID = 'goosedev1-api-client';
const OPENSKY_CLIENT_SECRET = 'BFgjdAnWGiBl7BaylsUOwmk9CJB0pJKv';
const OPENSKY_BASE = `https://${OPENSKY_CLIENT_ID}:${OPENSKY_CLIENT_SECRET}@opensky-network.org/api`;

// CORS proxy for browser requests
const CORS_PROXY = 'https://corsproxy.io/?';

// Airport coordinates for the API (ICAO codes)
const airports = {
    'KJFK': { name: 'JFK International', city: 'New York', lat: 40.6413, lon: -73.7781 },
    'KLAX': { name: 'Los Angeles Intl', city: 'Los Angeles', lat: 33.9425, lon: -118.4081 },
    'KORD': { name: "O'Hare International", city: 'Chicago', lat: 41.9742, lon: -87.9073 },
    'KATL': { name: 'Hartsfield-Jackson', city: 'Atlanta', lat: 33.6407, lon: -84.4277 },
    'KSFO': { name: 'San Francisco Intl', city: 'San Francisco', lat: 37.6213, lon: -122.379 },
    'KDFW': { name: 'Dallas/Fort Worth', city: 'Dallas', lat: 32.8998, lon: -97.0403 },
    'KDEN': { name: 'Denver International', city: 'Denver', lat: 39.8561, lon: -104.6737 },
    'KMIA': { name: 'Miami International', city: 'Miami', lat: 25.7959, lon: -80.2870 }
};

// Airline callsign prefixes to names
const airlineCallsigns = {
    'AAL': 'American Airlines',
    'UAL': 'United Airlines',
    'DAL': 'Delta Air Lines',
    'SWA': 'Southwest Airlines',
    'JBU': 'JetBlue Airways',
    'ASA': 'Alaska Airlines',
    'FFT': 'Frontier Airlines',
    'NKS': 'Spirit Airlines',
    'BAW': 'British Airways',
    'DLH': 'Lufthansa',
    'AFR': 'Air France',
    'UAE': 'Emirates',
    'ACA': 'Air Canada',
    'KLM': 'KLM Royal Dutch',
    'VIR': 'Virgin Atlantic',
    'JAL': 'Japan Airlines',
    'ANA': 'All Nippon Airways',
    'CPA': 'Cathay Pacific',
    'SIA': 'Singapore Airlines',
    'QFA': 'Qantas',
    'ETD': 'Etihad Airways',
    'THY': 'Turkish Airlines',
    'SKW': 'SkyWest Airlines',
    'RPA': 'Republic Airways',
    'ENY': 'Envoy Air',
    'EJA': 'NetJets',
    'FDX': 'FedEx Express',
    'UPS': 'UPS Airlines'
};

// Get airline name from callsign
function getAirlineFromCallsign(callsign) {
    if (!callsign) return { code: 'N/A', name: 'Unknown Airline' };
    
    const prefix = callsign.substring(0, 3).toUpperCase();
    const name = airlineCallsigns[prefix] || 'Private/Charter';
    return { code: prefix, name: name };
}

// Fetch real flight data from OpenSky Network
async function fetchFlights() {
    loadingIndicator.classList.remove('hidden');
    flightList.innerHTML = '';
    
    const airportCode = airportSelect.value;
    const airport = airports[airportCode];
    
    // Go directly to live aircraft data (more reliable than arrivals endpoint)
    logActivity(`Fetching live aircraft near ${airport.name}...`);
    await fetchLiveAircraft(airportCode);
    
    loadingIndicator.classList.add('hidden');
    updateStats();
    renderFlights();
    updateMapDots();
}

// Fetch live aircraft near an airport (fallback/alternative)
async function fetchLiveAircraft(airportCode) {
    const airport = airports[airportCode];
    
    // Define bounding box around airport (roughly 100km radius)
    const latDelta = 1.0; // ~111km
    const lonDelta = 1.5; // varies by latitude
    
    const lamin = airport.lat - latDelta;
    const lamax = airport.lat + latDelta;
    const lomin = airport.lon - lonDelta;
    const lomax = airport.lon + lonDelta;
    
    try {
        // Fetch live aircraft via CORS proxy with embedded auth
        const liveApiUrl = `${OPENSKY_BASE}/states/all?lamin=${lamin}&lomin=${lomin}&lamax=${lamax}&lomax=${lomax}`;
        const response = await fetch(CORS_PROXY + encodeURIComponent(liveApiUrl));
        
        if (!response.ok) {
            throw new Error(`Live API Error: ${response.status}`);
        }
        
        const data = await response.json();
        
        if (data && data.states && data.states.length > 0) {
            const now = new Date();
            
            allFlights = data.states
                .filter(state => state[1] && state[1].trim()) // Has callsign
                .slice(0, 30) // Limit to 30 flights
                .map((state, index) => {
                    const [
                        icao24, callsign, originCountry, timePosition, lastContact,
                        longitude, latitude, baroAltitude, onGround, velocity,
                        trueTrack, verticalRate, sensors, geoAltitude, squawk,
                        spi, positionSource
                    ] = state;
                    
                    const airline = getAirlineFromCallsign(callsign);
                    
                    // Calculate rough ETA based on distance and speed
                    const distanceToAirport = calculateDistance(
                        latitude, longitude,
                        airport.lat, airport.lon
                    );
                    const speedKmh = (velocity || 200) * 3.6; // m/s to km/h
                    const etaMinutes = speedKmh > 0 ? (distanceToAirport / speedKmh) * 60 : 30;
                    const eta = new Date(now.getTime() + etaMinutes * 60000);
                    
                    // Determine status
                    let status;
                    if (onGround) {
                        status = 'landed';
                    } else if (distanceToAirport < 20) {
                        status = 'on-time'; // Approaching
                    } else {
                        status = 'en-route';
                    }
                    
                    return {
                        id: icao24,
                        flightNumber: callsign ? callsign.trim() : `ICAO-${icao24}`,
                        airline: airline.name,
                        airlineCode: airline.code,
                        origin: originCountry || 'Unknown',
                        originCity: originCountry || 'Unknown',
                        destination: airportCode,
                        destinationCity: airport.city,
                        eta: eta,
                        status: status,
                        delay: 0,
                        gate: onGround ? `${String.fromCharCode(65 + Math.floor(Math.random() * 6))}${Math.floor(Math.random() * 40) + 1}` : 'TBD',
                        aircraft: 'Live Aircraft',
                        icao24: icao24,
                        altitude: Math.round((geoAltitude || baroAltitude || 0) * 3.28084), // meters to feet
                        speed: Math.round((velocity || 0) * 1.94384), // m/s to knots
                        latitude: latitude,
                        longitude: longitude,
                        heading: trueTrack,
                        verticalRate: verticalRate,
                        onGround: onGround,
                        distanceToAirport: Math.round(distanceToAirport)
                    };
                });
            
            // Sort by distance to airport (closest first)
            allFlights.sort((a, b) => (a.distanceToAirport || 999) - (b.distanceToAirport || 999));
            
            logActivity(`✅ Loaded ${allFlights.length} LIVE aircraft near ${airport.name}`);
        } else {
            allFlights = [];
            logActivity(`No aircraft found near ${airport.name}`);
        }
        
    } catch (error) {
        console.error('Error fetching live aircraft:', error);
        logActivity(`⚠️ Live data error: ${error.message}`);
        allFlights = [];
    }
}

// Calculate distance between two coordinates (Haversine formula)
function calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371; // Earth's radius in km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = 
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
        Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

// Update statistics
function updateStats() {
    document.getElementById('totalFlights').textContent = allFlights.length;
    document.getElementById('onTimeFlights').textContent = allFlights.filter(f => f.status === 'on-time').length;
    document.getElementById('delayedFlights').textContent = allFlights.filter(f => f.status === 'delayed').length;
    document.getElementById('landedFlights').textContent = allFlights.filter(f => f.status === 'landed').length;
}

// Render flight list
function renderFlights() {
    const startIndex = (currentPage - 1) * flightsPerPage;
    const endIndex = startIndex + flightsPerPage;
    const pageFlights = allFlights.slice(startIndex, endIndex);
    
    flightList.innerHTML = pageFlights.map((flight, index) => {
        const globalIndex = startIndex + index;
        const isHighlighted = globalIndex === highlightedFlightIndex;
        const isSelected = globalIndex === selectedFlightIndex;
        
        return `
            <div class="flight-card ${isHighlighted ? 'highlighted' : ''} ${isSelected ? 'selected' : ''}" 
                 data-index="${globalIndex}"
                 onclick="selectFlight(${globalIndex})">
                <div class="flight-number">${flight.flightNumber}</div>
                <div class="flight-route">
                    <span class="flight-origin">${flight.origin} → ${flight.destination}</span>
                    <span class="flight-airline">${flight.airline}</span>
                </div>
                <div class="flight-time">
                    <span class="flight-eta">${formatTime(flight.eta)}</span>
                    <span class="flight-eta-label">ETA</span>
                </div>
                <div class="flight-status">
                    <span class="status-badge ${flight.status}">${formatStatus(flight.status)}</span>
                </div>
            </div>
        `;
    }).join('');
    
    // Update pagination
    const totalPages = Math.ceil(allFlights.length / flightsPerPage);
    pageInfo.textContent = `Page ${currentPage} of ${totalPages}`;
    prevPageBtn.disabled = currentPage === 1;
    nextPageBtn.disabled = currentPage === totalPages;
}

// Format time
function formatTime(date) {
    return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
}

// Format status
function formatStatus(status) {
    return status.replace('-', ' ').toUpperCase();
}

// Select a flight
function selectFlight(index) {
    selectedFlightIndex = index;
    highlightedFlightIndex = index;
    renderFlights();
    showFlightDetails(allFlights[index]);
    logActivity(`Selected flight ${allFlights[index].flightNumber}`);
}

// Show flight details
function showFlightDetails(flight) {
    if (!flight) {
        flightDetails.innerHTML = `
            <div class="no-selection">
                <span class="no-selection-icon">✊</span>
                <p>Make a fist gesture to select a flight</p>
            </div>
        `;
        return;
    }
    
    flightDetails.innerHTML = `
        <div class="detail-header">
            <div class="detail-flight-number">${flight.flightNumber}</div>
            <div class="detail-airline">${flight.airline}</div>
        </div>
        
        <div class="detail-route">
            <div class="route-point">
                <div class="route-code">${flight.origin}</div>
                <div class="route-city">${flight.originCity}</div>
            </div>
            <div class="route-arrow">✈️ →</div>
            <div class="route-point">
                <div class="route-code">${flight.destination}</div>
                <div class="route-city">${flight.destinationCity}</div>
            </div>
        </div>
        
        <div class="detail-row">
            <span class="detail-label">Status</span>
            <span class="detail-value"><span class="status-badge ${flight.status}">${formatStatus(flight.status)}</span></span>
        </div>
        <div class="detail-row">
            <span class="detail-label">ETA</span>
            <span class="detail-value">${formatTime(flight.eta)}</span>
        </div>
        ${flight.delay > 0 ? `
        <div class="detail-row">
            <span class="detail-label">Delay</span>
            <span class="detail-value" style="color: var(--danger-color)">+${flight.delay} min</span>
        </div>
        ` : ''}
        <div class="detail-row">
            <span class="detail-label">Gate</span>
            <span class="detail-value">${flight.gate}</span>
        </div>
        <div class="detail-row">
            <span class="detail-label">Aircraft</span>
            <span class="detail-value">${flight.aircraft}</span>
        </div>
        <div class="detail-row">
            <span class="detail-label">Altitude</span>
            <span class="detail-value">${flight.altitude.toLocaleString()} ft</span>
        </div>
        <div class="detail-row">
            <span class="detail-label">Speed</span>
            <span class="detail-value">${flight.speed} knots</span>
        </div>
    `;
}

// Update map dots
function updateMapDots() {
    const dotsContainer = document.getElementById('flightDots');
    if (!dotsContainer) return;
    
    dotsContainer.innerHTML = allFlights.slice(0, 15).map((flight, i) => {
        const angle = (i / 15) * Math.PI * 2;
        const radius = 30 + Math.random() * 35;
        const x = 50 + Math.cos(angle) * radius;
        const y = 50 + Math.sin(angle) * radius;
        return `<div class="flight-dot" style="left: ${x}%; top: ${y}%;" title="${flight.flightNumber}"></div>`;
    }).join('');
}

// Log activity
function logActivity(message) {
    const li = document.createElement('li');
    li.textContent = `${new Date().toLocaleTimeString()} - ${message}`;
    activityLog.insertBefore(li, activityLog.firstChild);
    
    // Keep only last 10 entries
    while (activityLog.children.length > 10) {
        activityLog.removeChild(activityLog.lastChild);
    }
}

// Show gesture feedback
function showGestureFeedback(text) {
    gestureFeedback.textContent = text;
    gestureFeedback.classList.add('visible');
    setTimeout(() => {
        gestureFeedback.classList.remove('visible');
    }, 400);
}

// ============================================
// GESTURE RECOGNITION (Simplified: Fist & Open Palm only)
// ============================================

// Check if finger is extended
function isFingerExtended(landmarks, fingerTip, fingerPip) {
    return landmarks[fingerTip].y < landmarks[fingerPip].y;
}

// Detect gesture from hand landmarks (only fist and open palm)
function detectGesture(landmarks) {
    if (!landmarks || landmarks.length < 21) return 'none';
    
    const thumbExtended = Math.abs(landmarks[4].x - landmarks[2].x) > 0.05;
    const indexExtended = isFingerExtended(landmarks, 8, 6);
    const middleExtended = isFingerExtended(landmarks, 12, 10);
    const ringExtended = isFingerExtended(landmarks, 16, 14);
    const pinkyExtended = isFingerExtended(landmarks, 20, 18);
    
    const extendedCount = [thumbExtended, indexExtended, middleExtended, ringExtended, pinkyExtended].filter(Boolean).length;
    
    // Open palm - all fingers extended (4+ to be lenient)
    if (extendedCount >= 4) {
        return 'open_palm';
    }
    
    // Fist - no or very few fingers extended (0-1)
    if (extendedCount <= 1) {
        return 'fist';
    }
    
    return 'none';
}

// Handle detected gesture
function handleGesture(gesture) {
    if (gestureDebounce || gesture === 'none') {
        return;
    }
    
    // Update display immediately for responsiveness
    const gestureNames = {
        'open_palm': '🖐️ Open Palm',
        'fist': '✊ Fist'
    };
    currentGestureDisplay.textContent = gestureNames[gesture] || gesture;
    
    // Only trigger action if gesture changed
    if (gesture === lastGesture) {
        return;
    }
    
    lastGesture = gesture;
    gestureDebounce = true;
    
    // Perform action based on gesture
    switch (gesture) {
        case 'fist':
            zoomIn();
            showGestureFeedback('🔍+ Zoom In');
            logActivity('Gesture: Zoom In');
            break;
            
        case 'open_palm':
            zoomOut();
            showGestureFeedback('🔍- Zoom Out');
            logActivity('Gesture: Zoom Out');
            break;
    }
    
    // Shorter debounce for smoother response
    setTimeout(() => {
        gestureDebounce = false;
        lastGesture = null;
    }, 300);
}

// ============================================
// MAP ZOOM FUNCTIONS
// ============================================

function zoomIn() {
    if (mapZoomLevel < 3) {
        mapZoomLevel += 0.25;
        applyMapZoom();
    }
}

function zoomOut() {
    if (mapZoomLevel > 0.5) {
        mapZoomLevel -= 0.25;
        applyMapZoom();
    }
}

function applyMapZoom() {
    const mapView = document.getElementById('mapView');
    if (mapView) {
        mapView.style.transform = `scale(${mapZoomLevel})`;
        mapView.style.transition = 'transform 0.15s ease-out';
    }
    
    // Update zoom indicator
    updateZoomIndicator();
}

function updateZoomIndicator() {
    let zoomIndicator = document.getElementById('zoomIndicator');
    if (!zoomIndicator) {
        // Create zoom indicator if it doesn't exist
        zoomIndicator = document.createElement('div');
        zoomIndicator.id = 'zoomIndicator';
        zoomIndicator.style.cssText = `
            position: absolute;
            bottom: 15px;
            right: 15px;
            background: rgba(0, 212, 255, 0.2);
            border: 1px solid var(--primary-color);
            border-radius: 8px;
            padding: 8px 12px;
            font-family: 'Orbitron', monospace;
            font-size: 0.85rem;
            color: var(--primary-color);
            z-index: 10;
        `;
        mapContainer.appendChild(zoomIndicator);
    }
    zoomIndicator.textContent = `Zoom: ${Math.round(mapZoomLevel * 100)}%`;
}

// ============================================
// PAGINATION FUNCTIONS
// ============================================

function previousPage() {
    if (currentPage > 1) {
        currentPage--;
        highlightedFlightIndex = (currentPage - 1) * flightsPerPage;
        renderFlights();
    }
}

function nextPage() {
    const totalPages = Math.ceil(allFlights.length / flightsPerPage);
    if (currentPage < totalPages) {
        currentPage++;
        highlightedFlightIndex = (currentPage - 1) * flightsPerPage;
        renderFlights();
    }
}

function toggleView() {
    isMapView = !isMapView;
    
    if (isMapView) {
        flightListContainer.style.display = 'none';
        document.querySelector('.pagination').style.display = 'none';
        mapContainer.style.display = 'block';
        listViewBtn.classList.remove('active');
        mapViewBtn.classList.add('active');
        // Initialize zoom indicator when switching to map
        updateZoomIndicator();
    } else {
        flightListContainer.style.display = 'block';
        document.querySelector('.pagination').style.display = 'flex';
        mapContainer.style.display = 'none';
        listViewBtn.classList.add('active');
        mapViewBtn.classList.remove('active');
    }
}

// ============================================
// MEDIAPIPE HANDS SETUP
// ============================================

function initializeMediaPipe() {
    handsInstance = new Hands({
        locateFile: (file) => {
            return `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`;
        }
    });
    
    handsInstance.setOptions({
        maxNumHands: 1,
        modelComplexity: 1,
        minDetectionConfidence: 0.7,
        minTrackingConfidence: 0.5
    });
    
    handsInstance.onResults(onHandResults);
}

function onHandResults(results) {
    // Clear canvas
    canvasCtx.save();
    canvasCtx.clearRect(0, 0, handCanvas.width, handCanvas.height);
    
    // Mirror the entire canvas for drawing
    canvasCtx.scale(-1, 1);
    canvasCtx.translate(-handCanvas.width, 0);
    
    // Draw camera feed
    canvasCtx.drawImage(results.image, 0, 0, handCanvas.width, handCanvas.height);
    
    if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
        const landmarks = results.multiHandLandmarks[0];
        
        // Draw hand landmarks (now mirrored with the video)
        drawConnectors(canvasCtx, landmarks, HAND_CONNECTIONS, {
            color: '#00d4ff',
            lineWidth: 3
        });
        drawLandmarks(canvasCtx, landmarks, {
            color: '#ff6b35',
            lineWidth: 2,
            radius: 5
        });
        
        // Detect and handle gesture
        const gesture = detectGesture(landmarks);
        handleGesture(gesture);
        
        // Update status
        gestureStatus.querySelector('.status-dot').classList.add('active');
        gestureStatus.querySelector('span:last-child').textContent = 'Hand Detected';
    } else {
        currentGestureDisplay.textContent = 'No Hand';
        gestureStatus.querySelector('.status-dot').classList.remove('active');
        gestureStatus.querySelector('span:last-child').textContent = 'Waiting for hand...';
    }
    
    canvasCtx.restore();
}

// Start camera
async function startCamera() {
    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            video: { width: 640, height: 480, facingMode: 'user' }
        });
        
        webcam.srcObject = stream;
        await webcam.play();
        
        // Set canvas size
        handCanvas.width = webcam.videoWidth;
        handCanvas.height = webcam.videoHeight;
        
        // Hide overlay
        cameraOverlay.classList.add('hidden');
        
        // Update status
        gestureStatus.querySelector('span:last-child').textContent = 'Camera Active';
        logActivity('Camera started successfully');
        
        // Start processing frames
        processFrame();
        
    } catch (error) {
        console.error('Error accessing camera:', error);
        cameraOverlay.innerHTML = `<p>Camera access denied<br><small>${error.message}</small></p>`;
        logActivity('Camera access denied');
    }
}

// Process video frames
async function processFrame() {
    if (webcam.readyState === 4 && handsInstance) {
        await handsInstance.send({ image: webcam });
    }
    requestAnimationFrame(processFrame);
}

// ============================================
// EVENT LISTENERS
// ============================================

// Camera overlay click
cameraOverlay.addEventListener('click', startCamera);

// Airport selector
airportSelect.addEventListener('change', fetchFlights);

// Pagination buttons
prevPageBtn.addEventListener('click', previousPage);
nextPageBtn.addEventListener('click', nextPage);

// View toggle buttons
listViewBtn.addEventListener('click', () => {
    if (isMapView) toggleView();
});
mapViewBtn.addEventListener('click', () => {
    if (!isMapView) toggleView();
});

// Update clock
function updateClock() {
    const now = new Date();
    document.getElementById('currentTime').textContent = now.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
    });
}

// Keyboard controls (fallback for zoom)
document.addEventListener('keydown', (e) => {
    switch (e.key) {
        case '+':
        case '=':
            zoomIn();
            showGestureFeedback('🔍+ Zoom In');
            break;
        case '-':
        case '_':
            zoomOut();
            showGestureFeedback('🔍- Zoom Out');
            break;
    }
});

// ============================================
// INITIALIZATION
// ============================================

function init() {
    // Update clock every second
    updateClock();
    setInterval(updateClock, 1000);
    
    // Initialize MediaPipe
    initializeMediaPipe();
    
    // Fetch initial flight data
    fetchFlights();
    
    // Auto-refresh flights every 60 seconds
    setInterval(fetchFlights, 60000);
    
    logActivity('Gesture Flight Tracker initialized');
}

// Start the app
init();
