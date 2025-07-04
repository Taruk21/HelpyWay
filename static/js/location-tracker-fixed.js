// Location Tracker JavaScript
class LocationTracker {
    constructor() {
        this.map = null;
        this.currentPosition = null;
        this.userMarker = null;
        this.hazardMarkers = [];
        this.tracking = false;
        this.trackingInterval = null;
        this.trackCount = 0;
        this.hazardTypes = {};
        this.routingMode = false;
        this.routePoints = [];
        this.routeControl = null;
        
        this.initializeApp();
    }

    async initializeApp() {
        try {
            await this.initMap();
            await this.loadHazardTypes();
            await this.loadHazards();
            this.setupEventListeners();
            this.loadSessionStats();
            // Automatically request location permission on app start
            await this.requestLocationPermission();
            this.showToast('Uygulama başarıyla yüklendi', 'success');
        } catch (error) {
            console.error('App initialization error:', error);
            this.showToast('Uygulama başlatılırken hata oluştu', 'error');
        }
    }

    initMap() {
        return new Promise((resolve) => {
            // Initialize map with Turkey center
            this.map = L.map('map').setView([39.9334, 32.8597], 6);

            // Add tile layer
            L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
                attribution: '© OpenStreetMap contributors',
                maxZoom: 18
            }).addTo(this.map);

            // Add map click handler for hazard reporting or routing
            this.map.on('click', (e) => {
                if (this.routingMode) {
                    this.addRoutePoint(e.latlng);
                } else {
                    this.showHazardModal(e.latlng.lat, e.latlng.lng);
                }
            });

            resolve();
        });
    }

    async loadHazardTypes() {
        try {
            const response = await fetch('/api/hazard-types');
            const data = await response.json();
            
            if (data.success) {
                this.hazardTypes = data.types;
                this.setupQuickHazardButtons();
            }
        } catch (error) {
            console.error('Error loading hazard types:', error);
        }
    }
setupQuickHazardButtons() {
    const container = document.getElementById('quickHazardButtons');
    container.innerHTML = '';

    Object.entries(this.hazardTypes).forEach(([type, info]) => {
        const button = document.createElement('button');
        button.className = 'btn hazard-btn';
        button.setAttribute('data-type', type);
        
        button.innerHTML = `
            <div class="hazard-btn-content">
                <div class="hazard-icon">${info.icon}</div>
                <div class="hazard-label">${info.name}</div>
            </div>
        `;
        
        button.onclick = () => this.quickReportHazard(type);
        container.appendChild(button);
    });
}
    setupEventListeners() {
        // Hazard form submission
        document.getElementById('submitHazardBtn').addEventListener('click', () => {
            this.submitHazard();
        });

        // Refresh history
        document.getElementById('refreshHistoryBtn').addEventListener('click', () => {
            this.loadLocationHistory();
        });

        // Route toggle button
        document.getElementById('routeToggle').addEventListener('click', () => {
            this.toggleRoutingMode();
        });

        // Clear route button
        document.getElementById('clearRoute').addEventListener('click', () => {
            this.clearRoute();
        });

        // Location permission button
        document.getElementById('locationPermissionBtn').addEventListener('click', () => {
            this.requestLocationPermission();
        });
    }

    async requestLocationPermission() {
        if ('geolocation' in navigator) {
            try {
                const position = await new Promise((resolve, reject) => {
                    navigator.geolocation.getCurrentPosition(resolve, reject, {
                        enableHighAccuracy: true,
                        timeout: 10000,
                        maximumAge: 300000
                    });
                });
                
                // Automatically set current position and start tracking
                this.currentPosition = {
                    lat: position.coords.latitude,
                    lng: position.coords.longitude,
                    accuracy: position.coords.accuracy
                };

                this.updateLocationMarker();
                this.saveLocation();
                this.updateLocationStatus();
                this.startAutomaticTracking();
                
                // Hide location permission button since we now have access
                document.getElementById('locationPermissionBtn').style.display = 'none';
                
                this.showToast('Konum başarıyla alındı', 'success');
            } catch (error) {
                let errorMessage = 'Konum erişimi reddedildi';
                let toastMessage = 'Konum erişimi için izin vermeniz gerekiyor';
                
                // Provide specific error messages based on error code
                if (error.code === 1) { // PERMISSION_DENIED
                    errorMessage = 'Konum izni reddedildi';
                    toastMessage = 'Tarayıcı ayarlarından konum iznini açın ve sayfayı yenileyin';
                } else if (error.code === 2) { // POSITION_UNAVAILABLE
                    errorMessage = 'Konum bulunamadı';
                    toastMessage = 'GPS açık olduğundan emin olun';
                } else if (error.code === 3) { // TIMEOUT
                    errorMessage = 'Konum zaman aşımı';
                    toastMessage = 'Konum alınamadı, tekrar deneyin';
                }
                
                this.updateLocationStatus(errorMessage);
                this.showToast(toastMessage, 'warning');
                
                // Show location permission button for manual retry
                document.getElementById('locationPermissionBtn').style.display = 'inline-block';
                
                // Show detailed help message
                this.showLocationHelp();
                console.warn('Location permission error:', error);
            }
        } else {
            this.updateLocationStatus('Desteklenmiyor');
            this.showToast('Bu cihaz konum hizmetlerini desteklemiyor', 'error');
        }
    }

    getCurrentLocation() {
        if (!navigator.geolocation) {
            return;
        }

        navigator.geolocation.getCurrentPosition(
            (position) => {
                this.currentPosition = {
                    lat: position.coords.latitude,
                    lng: position.coords.longitude,
                    accuracy: position.coords.accuracy
                };

                this.updateLocationMarker();
                this.saveLocation();
                this.updateLocationStatus();
            },
            (error) => {
                console.warn('Location update failed:', error);
            },
            {
                enableHighAccuracy: true,
                timeout: 15000,
                maximumAge: 300000
            }
        );
    }

    updateLocationMarker() {
        if (!this.currentPosition || !this.map) return;

        // Remove existing marker
        if (this.userMarker) {
            this.map.removeLayer(this.userMarker);
        }

        // Add new marker
        this.userMarker = L.marker([this.currentPosition.lat, this.currentPosition.lng])
            .addTo(this.map)
            .bindPopup(`
                <strong>Mevcut Konum</strong><br>
                Lat: ${this.currentPosition.lat.toFixed(6)}<br>
                Lng: ${this.currentPosition.lng.toFixed(6)}<br>
                Doğruluk: ${this.currentPosition.accuracy}m
            `);

        // Center map on user location
        this.map.setView([this.currentPosition.lat, this.currentPosition.lng], 15);
    }

    async saveLocation() {
        if (!this.currentPosition) return;

        try {
            const response = await fetch('/api/save-location', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    latitude: this.currentPosition.lat,
                    longitude: this.currentPosition.lng,
                    accuracy: this.currentPosition.accuracy,
                    session_type: this.tracking ? 'continuous' : 'single'
                })
            });

            const data = await response.json();
            
            if (data.success) {
                this.trackCount = data.total_points;
                this.updateTrackCount();
                this.loadLocationHistory();
            } else {
                console.error('Save location error:', data.message);
            }
        } catch (error) {
            console.error('Save location error:', error);
        }
    }

    startAutomaticTracking() {
        if (!this.currentPosition) {
            return;
        }

        this.tracking = true;
        this.trackingInterval = setInterval(() => {
            this.getCurrentLocation();
        }, 60000); // Track every 60 seconds

        document.getElementById('sessionStatus').textContent = 'Aktif';
    }

    updateLocationStatus(status = null) {
        const locationElement = document.getElementById('locationStatus');
        if (status) {
            locationElement.innerHTML = `<i class="fas fa-exclamation-triangle me-1"></i>${status}`;
            locationElement.className = 'navbar-text text-warning';
        } else if (this.currentPosition) {
            locationElement.innerHTML = `<i class="fas fa-map-marker-alt me-1"></i>Konum aktif`;
            locationElement.className = 'navbar-text text-success';
        }
    }

    updateTrackCount() {
        document.getElementById('trackCount').textContent = this.trackCount;
    }

    async loadLocationHistory() {
        try {
            const response = await fetch('/api/location-history');
            const data = await response.json();
            
            if (data.success) {
                this.displayLocationHistory(data.tracks);
            }
        } catch (error) {
            console.error('Error loading location history:', error);
        }
    }

    displayLocationHistory(tracks) {
        const tbody = document.getElementById('locationHistoryTable');
        
        if (!tracks || tracks.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="3" class="text-center text-muted">
                        <i class="fas fa-info-circle me-1"></i>
                        Henüz konum kaydı yok
                    </td>
                </tr>
            `;
            return;
        }

        tbody.innerHTML = tracks.map(track => `
            <tr>
                <td>${new Date(track.timestamp).toLocaleString('tr-TR')}</td>
                <td>${track.latitude.toFixed(6)}, ${track.longitude.toFixed(6)}</td>
                <td>${track.accuracy ? track.accuracy + 'm' : 'N/A'}</td>
            </tr>
        `).join('');
    }

    async loadSessionStats() {
        try {
            const response = await fetch('/api/session-stats');
            const data = await response.json();
            
            if (data.success && data.session) {
                this.trackCount = data.session.total_points || 0;
                this.updateTrackCount();
            }
        } catch (error) {
            console.error('Error loading session stats:', error);
        }
    }

    async loadHazards() {
        try {
            const response = await fetch('/api/hazards');
            const data = await response.json();
            
            if (data.success) {
                this.displayHazards(data.hazards);
                document.getElementById('hazardCount').textContent = data.count;
            }
        } catch (error) {
            console.error('Error loading hazards:', error);
        }
    }

    displayHazards(hazards) {
        // Clear existing hazard markers
        this.hazardMarkers.forEach(marker => {
            this.map.removeLayer(marker);
        });
        this.hazardMarkers = [];

        // Add hazard markers
        hazards.forEach(hazard => {
            const typeInfo = this.hazardTypes[hazard.type] || { icon: '⚠️', color: '#ff0000', name: 'Bilinmeyen' };
            
            const marker = L.marker([hazard.latitude, hazard.longitude], {
                icon: L.divIcon({
                    className: 'hazard-marker',
                    html: `<div style="background-color: ${typeInfo.color}; width: 30px; height: 30px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 16px; cursor: pointer;">${typeInfo.icon}</div>`,
                    iconSize: [30, 30],
                    iconAnchor: [15, 15]
                })
            }).addTo(this.map);

            const popupContent = `
                <div class="hazard-popup">
                    <strong>${typeInfo.name}</strong><br>
                    Şiddet: ${hazard.severity}<br>
                    ${hazard.description ? `Açıklama: ${hazard.description}<br>` : ''}
                    Tarih: ${new Date(hazard.timestamp).toLocaleString('tr-TR')}<br>
                    <hr>
                    <button class="btn btn-success btn-sm mt-2" onclick="window.locationTracker.resolveHazard(${hazard.id})">
                        <i class="fas fa-check"></i> Tehlike Kaldırıldı
                    </button>
                </div>
            `;

            marker.bindPopup(popupContent);
            this.hazardMarkers.push(marker);
        });
    }

    quickReportHazard(type) {
        if (!this.currentPosition) {
            this.showToast('Önce konum alın', 'warning');
            return;
        }

        this.showHazardModal(this.currentPosition.lat, this.currentPosition.lng, type);
    }

    showHazardModal(lat, lng, preselectedType = null) {
        // Set coordinates
        this.hazardModalCoords = { lat, lng };
        
        // Update location text
        document.getElementById('hazardLocationText').textContent = 
            `${lat.toFixed(6)}, ${lng.toFixed(6)}`;

        // Preselect type if provided
        if (preselectedType) {
            document.getElementById('hazardType').value = preselectedType;
        }

        // Show modal
        const modal = new bootstrap.Modal(document.getElementById('hazardModal'));
        modal.show();
    }

    async submitHazard() {
        const type = document.getElementById('hazardType').value;
        const severity = document.getElementById('hazardSeverity').value;
        const description = document.getElementById('hazardDescription').value;

        if (!type) {
            this.showToast('Lütfen tehlike türünü seçin', 'warning');
            return;
        }

        if (!this.hazardModalCoords) {
            this.showToast('Konum bilgisi bulunamadı', 'error');
            return;
        }

        const submitBtn = document.getElementById('submitHazardBtn');
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin me-1"></i>Bildiriliyor...';

        try {
            const response = await fetch('/api/hazards', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    latitude: this.hazardModalCoords.lat,
                    longitude: this.hazardModalCoords.lng,
                    type: type,
                    severity: severity,
                    description: description
                })
            });

            const data = await response.json();

            if (data.success) {
                this.showToast('Tehlike başarıyla bildirildi', 'success');
                bootstrap.Modal.getInstance(document.getElementById('hazardModal')).hide();
                
                // Reset form
                document.getElementById('hazardForm').reset();
                
                // Check for multiple reports in the same area
                await this.checkMultipleReports(this.hazardModalCoords.lat, this.hazardModalCoords.lng);
                
                // Reload hazards
                await this.loadHazards();
            } else {
                this.showToast('Tehlike bildirilemedi: ' + data.message, 'error');
            }
        } catch (error) {
            console.error('Submit hazard error:', error);
            this.showToast('Tehlike bildirimi sırasında hata oluştu', 'error');
        } finally {
            submitBtn.disabled = false;
            submitBtn.innerHTML = '<i class="fas fa-exclamation-triangle me-1"></i>Tehlikeyi Bildir';
        }
    }

    async resolveHazard(hazardId) {
        // Show confirmation dialog
        if (!confirm('Bu tehlikeyi kaldırıldı olarak işaretlemek istediğinizden emin misiniz?')) {
            return;
        }

        try {
            const response = await fetch(`/api/hazards/${hazardId}/resolve`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    hazard_id: hazardId
                })
            });

            const data = await response.json();

            if (data.success) {
                this.showToast('Tehlike kaldırıldı olarak işaretlendi', 'success');
                // Reload hazards to remove the resolved one
                await this.loadHazards();
            } else {
                this.showToast('İşlem başarısız: ' + data.message, 'error');
            }
        } catch (error) {
            console.error('Resolve hazard error:', error);
            this.showToast('İşlem sırasında hata oluştu', 'error');
        }
    }

    async checkMultipleReports(latitude, longitude) {
        try {
            const response = await fetch('/api/check-multiple-reports', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    latitude: latitude,
                    longitude: longitude
                })
            });

            const data = await response.json();

            if (data.success && data.authority_notified) {
                this.showToast(data.message, 'info');
            }
        } catch (error) {
            console.error('Check multiple reports error:', error);
        }
    }

    showToast(message, type = 'info') {
        const toast = document.getElementById('alertToast');
        const toastTitle = document.getElementById('toastTitle');
        const toastMessage = document.getElementById('toastMessage');

        // Set toast type and message
        const typeConfig = {
            success: { title: '✅ Başarılı', class: 'text-success' },
            error: { title: '❌ Hata', class: 'text-danger' },
            warning: { title: '⚠️ Uyarı', class: 'text-warning' },
            info: { title: 'ℹ️ Bilgi', class: 'text-info' }
        };

        const config = typeConfig[type] || typeConfig.info;
        toastTitle.textContent = config.title;
        toastTitle.className = `me-auto ${config.class}`;
        toastMessage.textContent = message;

        // Show toast
        const bsToast = new bootstrap.Toast(toast);
        bsToast.show();
    }

    // Routing functionality
    toggleRoutingMode() {
        this.routingMode = !this.routingMode;
        const routeToggle = document.getElementById('routeToggle');
        const clearRoute = document.getElementById('clearRoute');
        
        if (this.routingMode) {
            routeToggle.innerHTML = '<i class="fas fa-times"></i> Rota İptal';
            routeToggle.className = 'btn btn-sm btn-warning';
            clearRoute.style.display = 'inline-block';
            this.showToast('Rota moduna geçildi. Gitmek istediğiniz hedef noktayı haritadan seçin.', 'info');
        } else {
            routeToggle.innerHTML = '<i class="fas fa-route"></i> Rota';
            routeToggle.className = 'btn btn-sm btn-outline-info';
            this.clearRoute();
            this.showToast('Normal mod aktif. Haritaya dokunarak tehlike bildirebilirsiniz.', 'info');
        }
    }

    addRoutePoint(latlng) {
        if (!this.currentPosition) {
            this.showToast('Rota için önce konum izni vermeniz gerekiyor.', 'warning');
            return;
        }

        if (this.routePoints.length >= 1) {
            this.showToast('Sadece hedef nokta seçebilirsiniz. Rotayı temizleyip yeniden deneyin.', 'warning');
            return;
        }

        // Set destination point
        this.routePoints.push(latlng);
        
        // Add marker for destination point
        const destinationIcon = L.divIcon({
            className: 'route-point-marker',
            html: `<div style="background-color: #dc3545; color: white; width: 30px; height: 30px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 14px; font-weight: bold; border: 2px solid white; box-shadow: 0 2px 4px rgba(0,0,0,0.3);"><i class="fas fa-flag"></i></div>`,
            iconSize: [30, 30],
            iconAnchor: [15, 15]
        });

        const marker = L.marker([latlng.lat, latlng.lng], { icon: destinationIcon }).addTo(this.map);
        marker.bindPopup(`<strong>Hedef Nokta</strong><br>Lat: ${latlng.lat.toFixed(6)}<br>Lng: ${latlng.lng.toFixed(6)}`);

        this.calculateRoute();
    }

    calculateRoute() {
        if (this.routePoints.length !== 1 || !this.currentPosition) return;

        // Remove existing route if any
        if (this.routeControl) {
            this.map.removeControl(this.routeControl);
        }

        // Create routing control using current position as start
        this.routeControl = L.Routing.control({
            waypoints: [
                L.latLng(this.currentPosition.lat, this.currentPosition.lng), // Start from current location
                L.latLng(this.routePoints[0].lat, this.routePoints[0].lng)    // Go to selected destination
            ],
            routeWhileDragging: false,
            addWaypoints: false,
            createMarker: function() { return null; }, // Don't create default markers
            lineOptions: {
                styles: [
                    { color: '#007bff', weight: 6, opacity: 0.8 },
                    { color: '#ffffff', weight: 2, opacity: 1 }
                ]
            },
            show: false, // Hide the instruction panel
            router: L.Routing.osrmv1({
                serviceUrl: 'https://router.project-osrm.org/route/v1',
                profile: 'driving'
            })
        }).addTo(this.map);

        // Handle route found event
        this.routeControl.on('routesfound', (e) => {
            const routes = e.routes;
            const summary = routes[0].summary;
            
            // Convert distance and time
            const distance = (summary.totalDistance / 1000).toFixed(1); // km
            const time = Math.round(summary.totalTime / 60); // minutes
            
            this.showToast(`Rota hesaplandı: ${distance} km, yaklaşık ${time} dakika`, 'success');
            
            // Show route info popup
            const routeInfo = L.popup({
                closeButton: true,
                autoClose: false,
                closeOnClick: false,
                className: 'route-info-popup'
            })
            .setLatLng(this.routePoints[0])
            .setContent(`
                <div class="route-info">
                    <strong><i class="fas fa-route"></i> Rota Bilgisi</strong><br>
                    <i class="fas fa-road"></i> Mesafe: ${distance} km<br>
                    <i class="fas fa-clock"></i> Süre: ${time} dakika<br>
                    <small class="text-muted">Mevcut konumunuzdan hedefe</small>
                </div>
            `)
            .openOn(this.map);
        });

        // Handle routing error
        this.routeControl.on('routingerror', (e) => {
            this.showToast('Rota hesaplanamadı. Lütfen farklı noktalar deneyin.', 'error');
            console.error('Routing error:', e);
        });

        // Show clear route button
        document.getElementById('clearRoute').style.display = 'inline-block';
    }

    clearRoute() {
        // Remove route control
        if (this.routeControl) {
            this.map.removeControl(this.routeControl);
            this.routeControl = null;
        }

        // Clear route points
        this.routePoints = [];

        // Remove route point markers
        this.map.eachLayer((layer) => {
            if (layer.options && layer.options.icon && layer.options.icon.options.className === 'route-point-marker') {
                this.map.removeLayer(layer);
            }
        });

        // Hide clear route button
        document.getElementById('clearRoute').style.display = 'none';

        // Reset routing mode if active
        if (this.routingMode) {
            const routeToggle = document.getElementById('routeToggle');
            routeToggle.innerHTML = '<i class="fas fa-route"></i> Rota';
            routeToggle.className = 'btn btn-sm btn-outline-info';
            this.routingMode = false;
        }

        this.showToast('Rota temizlendi', 'info');
    }

    showLocationHelp() {
        // Create help modal content
        const helpContent = `
            <div class="alert alert-info">
                <h6><i class="fas fa-info-circle"></i> Konum İzni Nasıl Verilir?</h6>
                <hr>
                <p><strong>Chrome/Edge:</strong></p>
                <ul>
                    <li>Adres çubuğunun sol tarafındaki kilit simgesine tıklayın</li>
                    <li>"Konum" seçeneğini "İzin Ver" olarak değiştirin</li>
                    <li>Sayfayı yenileyin (F5)</li>
                </ul>
                <p><strong>Firefox:</strong></p>
                <ul>
                    <li>Adres çubuğunun sol tarafındaki kilidi simgesine tıklayın</li>
                    <li>"Konum" iznini açın</li>
                    <li>Sayfayı yenileyin</li>
                </ul>
                <p><strong>Mobil:</strong></p>
                <ul>
                    <li>Ayarlarda uygulumalara girerek HelpyWay uygulamasının GPS/Konum hizmetlerinin açık olduğundan emin olun</li>
                </ul>
            </div>
        `;

        // Show help in a toast or modal
        const helpToast = document.createElement('div');
        helpToast.className = 'toast show position-fixed top-0 start-50 translate-middle-x mt-3';
        helpToast.style.zIndex = '9999';
        helpToast.style.maxWidth = '400px';
        helpToast.innerHTML = `
            <div class="toast-header bg-info text-white">
                <i class="fas fa-question-circle me-2"></i>
                <strong class="me-auto">Konum İzni Yardımı</strong>
                <button type="button" class="btn-close btn-close-white" data-bs-dismiss="toast"></button>
            </div>
            <div class="toast-body">
                ${helpContent}
            </div>
        `;

        document.body.appendChild(helpToast);

        // Auto remove after 15 seconds
        setTimeout(() => {
            if (helpToast.parentNode) {
                helpToast.parentNode.removeChild(helpToast);
            }
        }, 15000);
    }
}

// Initialize app when page loads
document.addEventListener('DOMContentLoaded', () => {
    window.locationTracker = new LocationTracker();
});
