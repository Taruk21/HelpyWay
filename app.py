import os
import uuid
from datetime import datetime
from flask import Flask, render_template, request, jsonify, session
from flask_sqlalchemy import SQLAlchemy
from werkzeug.middleware.proxy_fix import ProxyFix

# create the app
app = Flask(__name__)
app.secret_key = os.environ.get("SESSION_SECRET", "dev-secret-key-location-tracker")

# Add ProxyFix middleware for production deployment
app.wsgi_app = ProxyFix(app.wsgi_app, x_proto=1, x_host=1)

# configure the database
app.config["SQLALCHEMY_DATABASE_URI"] = os.environ.get("DATABASE_URL", "sqlite:///location_tracker.db")
app.config["SQLALCHEMY_ENGINE_OPTIONS"] = {
    "pool_recycle": 300,
    "pool_pre_ping": True,
}
app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False

# initialize the app with the extension
db = SQLAlchemy(app)


# Database Models
class LocationTrack(db.Model):
    """Model to store location tracking data"""
    __tablename__ = 'location_tracks'
    
    id = db.Column(db.Integer, primary_key=True)
    session_id = db.Column(db.String(64), nullable=False, index=True)
    latitude = db.Column(db.Float, nullable=False)
    longitude = db.Column(db.Float, nullable=False)
    accuracy = db.Column(db.Float, nullable=True)
    timestamp = db.Column(db.DateTime, default=datetime.utcnow, nullable=False)
    user_agent = db.Column(db.String(255), nullable=True)
    ip_address = db.Column(db.String(45), nullable=True)
    
    def __repr__(self):
        return f'<LocationTrack {self.id}: ({self.latitude}, {self.longitude}) at {self.timestamp}>'
    
    def to_dict(self):
        """Convert location track to dictionary"""
        return {
            'id': self.id,
            'session_id': self.session_id,
            'latitude': self.latitude,
            'longitude': self.longitude,
            'accuracy': self.accuracy,
            'timestamp': self.timestamp.isoformat(),
            'user_agent': self.user_agent,
            'ip_address': self.ip_address
        }


class TrackingSession(db.Model):
    """Model to store tracking session information"""
    __tablename__ = 'tracking_sessions'
    
    id = db.Column(db.Integer, primary_key=True)
    session_id = db.Column(db.String(64), unique=True, nullable=False, index=True)
    start_time = db.Column(db.DateTime, default=datetime.utcnow, nullable=False)
    end_time = db.Column(db.DateTime, nullable=True)
    total_points = db.Column(db.Integer, default=0)
    session_type = db.Column(db.String(20), default='single')  # 'single' or 'continuous'
    user_agent = db.Column(db.String(255), nullable=True)
    ip_address = db.Column(db.String(45), nullable=True)
    
    def __repr__(self):
        return f'<TrackingSession {self.session_id}: {self.total_points} points>'
    
    def to_dict(self):
        """Convert tracking session to dictionary"""
        return {
            'id': self.id,
            'session_id': self.session_id,
            'start_time': self.start_time.isoformat(),
            'end_time': self.end_time.isoformat() if self.end_time else None,
            'total_points': self.total_points,
            'session_type': self.session_type,
            'user_agent': self.user_agent,
            'ip_address': self.ip_address
        }


class DangerReport(db.Model):
    """Model to store highway danger reports"""
    __tablename__ = 'danger_reports'
    
    id = db.Column(db.Integer, primary_key=True)
    latitude = db.Column(db.Float, nullable=False)
    longitude = db.Column(db.Float, nullable=False)
    danger_type = db.Column(db.String(50), nullable=False)  # 'hayvan', 'lastik', 'araç_parçası', 'diğer'
    description = db.Column(db.Text, nullable=True)
    severity = db.Column(db.String(20), default='orta')  # 'düşük', 'orta', 'yüksek'
    status = db.Column(db.String(20), default='aktif')  # 'aktif', 'çözümlendi', 'yanlış_alarm'
    reported_at = db.Column(db.DateTime, default=datetime.utcnow, nullable=False)
    reporter_session = db.Column(db.String(64), nullable=True)
    user_agent = db.Column(db.String(255), nullable=True)
    ip_address = db.Column(db.String(45), nullable=True)
    
    def __repr__(self):
        return f'<DangerReport {self.id}: {self.danger_type} at ({self.latitude}, {self.longitude})>'
    
    def to_dict(self):
        """Convert danger report to dictionary"""
        return {
            'id': self.id,
            'latitude': self.latitude,
            'longitude': self.longitude,
            'danger_type': self.danger_type,
            'description': self.description,
            'severity': self.severity,
            'status': self.status,
            'reported_at': self.reported_at.isoformat(),
            'reporter_session': self.reporter_session,
            'user_agent': self.user_agent,
            'ip_address': self.ip_address
        }


# Create tables
with app.app_context():
    db.create_all()


@app.route('/')
def index():
    """Serve the main location tracking page"""
    # Generate or get session ID for tracking
    if 'session_id' not in session:
        session['session_id'] = str(uuid.uuid4())
    
    return render_template('index.html')


@app.route('/api/save-location', methods=['POST'])
def save_location():
    """Save location data to database"""
    try:
        data = request.get_json()
        
        # Get session information
        session_id = session.get('session_id', str(uuid.uuid4()))
        user_agent = request.headers.get('User-Agent', '')
        ip_address = request.remote_addr
        
        # Create location track record
        location_track = LocationTrack(
            session_id=session_id,
            latitude=data['latitude'],
            longitude=data['longitude'],
            accuracy=data.get('accuracy'),
            user_agent=user_agent,
            ip_address=ip_address
        )
        
        db.session.add(location_track)
        
        # Update or create tracking session
        tracking_session = TrackingSession.query.filter_by(session_id=session_id).first()
        
        if not tracking_session:
            tracking_session = TrackingSession(
                session_id=session_id,
                session_type=data.get('session_type', 'single'),
                user_agent=user_agent,
                ip_address=ip_address
            )
            db.session.add(tracking_session)
        
        if tracking_session.total_points is None:
            tracking_session.total_points = 1
        else:
            tracking_session.total_points += 1
        tracking_session.end_time = datetime.utcnow()
        
        db.session.commit()
        
        return jsonify({
            'success': True,
            'message': 'Konum başarıyla kaydedildi',
            'session_id': session_id,
            'total_points': tracking_session.total_points
        })
        
    except Exception as e:
        db.session.rollback()
        return jsonify({
            'success': False,
            'message': f'Konum kaydedilemedi: {str(e)}'
        }), 500


@app.route('/api/location-history')
def get_location_history():
    """Get location history for current session"""
    try:
        session_id = session.get('session_id')
        if not session_id:
            return jsonify({'success': False, 'message': 'Oturum bulunamadı'})
        
        # Get recent location tracks for this session
        tracks = LocationTrack.query.filter_by(session_id=session_id)\
                                   .order_by(LocationTrack.timestamp.desc())\
                                   .limit(50).all()
        
        return jsonify({
            'success': True,
            'tracks': [track.to_dict() for track in tracks],
            'total_tracks': len(tracks)
        })
        
    except Exception as e:
        return jsonify({
            'success': False,
            'message': f'Geçmiş alınamadı: {str(e)}'
        }), 500


@app.route('/api/session-stats')
def get_session_stats():
    """Get statistics for current session"""
    try:
        session_id = session.get('session_id')
        if not session_id:
            return jsonify({'success': False, 'message': 'Oturum bulunamadı'})
        
        tracking_session = TrackingSession.query.filter_by(session_id=session_id).first()
        
        if tracking_session:
            return jsonify({
                'success': True,
                'session': tracking_session.to_dict()
            })
        else:
            return jsonify({
                'success': True,
                'session': None
            })
            
    except Exception as e:
        return jsonify({
            'success': False,
            'message': f'İstatistikler alınamadı: {str(e)}'
        }), 500


@app.route('/api/hazards', methods=['GET'])
def get_hazards():
    """Get all hazards"""
    try:
        dangers = DangerReport.query.filter_by(status='aktif').all()
        hazards = []

        type_mapping = {
            'hayvan': 'animal',
            'lastik': 'tire',
            'araç_parçası': 'car_part',
            'enkaz': 'debris',
            'çukur': 'pothole',
            'kaza': 'accident'
        }

        for danger in dangers:
            hazard = {
                'id': danger.id,
                'latitude': danger.latitude,
                'longitude': danger.longitude,
                'type': type_mapping.get(danger.danger_type, 'other'),
                'description': danger.description,
                'severity': danger.severity,
                'timestamp': danger.reported_at.isoformat(),
                'status': danger.status
            }
            hazards.append(hazard)
        
        return jsonify({
            'success': True,
            'hazards': hazards,
            'count': len(hazards)
        })
        
    except Exception as e:
        print(f"Error in get_hazards: {str(e)}")
        return jsonify({
            'success': False,
            'error': str(e)
        }), 500


@app.route('/api/hazards/<int:hazard_id>/resolve', methods=['POST'])
def resolve_hazard(hazard_id):
    """Mark a hazard as resolved"""
    try:
        # Find the hazard using the ID from the URL parameter
        hazard = DangerReport.query.get(hazard_id)
        if not hazard:
            return jsonify({
                'success': False,
                'message': 'Tehlike bulunamadı'
            }), 404
        
        # Update status to resolved
        hazard.status = 'çözümlendi'
        db.session.commit()
        
        return jsonify({
            'success': True,
            'message': 'Tehlike çözümlenmiş olarak işaretlendi'
        })
        
    except Exception as e:
        db.session.rollback()
        print(f"Error in resolve_hazard: {str(e)}")
        return jsonify({
            'success': False,
            'error': str(e)
        }), 500


@app.route('/api/check-multiple-reports', methods=['POST'])
def check_multiple_reports():
    """Check for multiple reports in the same area and notify authorities"""
    try:
        data = request.get_json()
        latitude = float(data['latitude'])
        longitude = float(data['longitude'])
        
        # Search for hazards within 100 meters (approximately 0.001 degrees)
        nearby_hazards = DangerReport.query.filter(
            db.func.abs(DangerReport.latitude - latitude) < 0.001,
            db.func.abs(DangerReport.longitude - longitude) < 0.001,
            DangerReport.status == 'aktif'
        ).all()
        
        if len(nearby_hazards) >= 3:
            # Create authority notification
            authority_notification = {
                'location': {
                    'latitude': latitude,
                    'longitude': longitude
                },
                'hazard_count': len(nearby_hazards),
                'hazards': [hazard.to_dict() for hazard in nearby_hazards],
                'notification_time': datetime.utcnow().isoformat(),
                'message': f'Bu bölgede {len(nearby_hazards)} adet tehlike raporu bulunmaktadır. Karayolları Genel Müdürlüğü\'ne bildirilmiştir.'
            }
            
            # In a real application, you would send this to the authorities
            # For now, we'll log it and return a response
            print(f"AUTHORITY NOTIFICATION: {authority_notification}")
            
            return jsonify({
                'success': True,
                'authority_notified': True,
                'message': f'Bu bölgede {len(nearby_hazards)} tehlike raporu tespit edildi. Karayolları Genel Müdürlüğü bilgilendirildi.',
                'hazard_count': len(nearby_hazards)
            })
        
        return jsonify({
            'success': True,
            'authority_notified': False,
            'hazard_count': len(nearby_hazards)
        })
        
    except Exception as e:
        print(f"Error in check_multiple_reports: {str(e)}")
        return jsonify({
            'success': False,
            'error': str(e)
        }), 500


@app.route('/api/hazards', methods=['POST'])
def add_hazard():
    """Add new hazard"""
    try:
        data = request.get_json()
        
        # Map hazard types
        danger_type_mapping = {
            'animal': 'hayvan',
            'tire': 'lastik',
            'car_part': 'araç_parçası',
            'debris': 'enkaz',
            'pothole': 'çukur',
            'accident': 'kaza'
        }
        
        severity_mapping = {
            'low': 'düşük',
            'medium': 'orta',
            'high': 'yüksek'
        }
        
        # Get session information
        session_id = session.get('session_id', str(uuid.uuid4()))
        user_agent = request.headers.get('User-Agent', '')
        ip_address = request.remote_addr
        
        # Create danger report
        danger_report = DangerReport(
            latitude=float(data['latitude']),
            longitude=float(data['longitude']),
            danger_type=danger_type_mapping.get(data['type'], 'diğer'),
            description=data.get('description', ''),
            severity=severity_mapping.get(data.get('severity', 'medium'), 'orta'),
            reporter_session=session_id,
            user_agent=user_agent,
            ip_address=ip_address
        )
        
        db.session.add(danger_report)
        db.session.commit()
        
        return jsonify({
            'success': True,
            'hazard': {
                'id': danger_report.id,
                'latitude': danger_report.latitude,
                'longitude': danger_report.longitude,
                'type': data['type'],
                'description': danger_report.description,
                'severity': data.get('severity', 'medium'),
                'timestamp': danger_report.reported_at.isoformat(),
                'status': danger_report.status
            },
            'message': 'Tehlike başarıyla eklendi'
        })
        
    except Exception as e:
        db.session.rollback()
        print(f"Error in add_hazard: {str(e)}")
        return jsonify({
            'success': False,
            'error': str(e)
        }), 500


@app.route('/api/hazard-types')
def get_hazard_types():
    """Get hazard types"""
    hazard_types = {
        'animal': {
            'name': 'Hayvan',
            'icon': '🐾',
            'color': '#ff6b6b'
        },
        'tire': {
            'name': 'Lastik',
            'icon': '🛞',
            'color': '#4ecdc4'
        },
        'car_part': {
            'name': 'Araba Parçası',
            'icon': '🔧',
            'color': '#45b7d1'
        },
        'debris': {
            'name': 'Enkaz/Döküntü',
            'icon': '⚠️',
            'color': '#f9ca24'
        },
        'pothole': {
            'name': 'Çukur',
            'icon': '🕳️',
            'color': '#a55eea'
        },
        'accident': {
            'name': 'Kaza',
            'icon': '🚨',
            'color': '#eb4d4b'
        }
    }
    
    return jsonify({
        'success': True,
        'types': hazard_types
    })


if __name__ == '__main__':
    app.run(debug=True)
