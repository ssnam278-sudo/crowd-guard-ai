"""Pure geometry, coordinate, and congestion state-machine logic."""
from dataclasses import dataclass, field
from typing import Optional

def point_in_polygon(point, polygon):
    x, y = point
    inside = False
    for i, (x1, y1) in enumerate(polygon):
        x2, y2 = polygon[(i + 1) % len(polygon)]
        cross = (x-x1)*(y2-y1) - (y-y1)*(x2-x1)
        if abs(cross) < 1e-8 and min(x1,x2)-1e-8 <= x <= max(x1,x2)+1e-8 and min(y1,y2)-1e-8 <= y <= max(y1,y2)+1e-8:
            return True
        if (y1 > y) != (y2 > y) and x < (x2-x1)*(y-y1)/(y2-y1) + x1:
            inside = not inside
    return inside

def normalized_to_pixels(points, width, height):
    return [(round(x*width), round(y*height)) for x,y in points]

def pixels_to_normalized(points, width, height):
    return [(x/width, y/height) for x,y in points]

def valid_polygon(points):
    if not isinstance(points, list) or len(points) < 3 or any(not isinstance(p,(list,tuple)) or len(p)!=2 or any(not isinstance(v,(int,float)) or not 0 <= v <= 1 for v in p) for p in points):
        return False
    def orient(a,b,c): return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
    n=len(points)
    for i in range(n):
        a,b=points[i],points[(i+1)%n]
        for j in range(i+1,n):
            if j in (i,(i+1)%n) or (j+1)%n in (i,(i+1)%n): continue
            c,d=points[j],points[(j+1)%n]
            if orient(a,b,c)*orient(a,b,d)<0 and orient(c,d,a)*orient(c,d,b)<0: return False
    return abs(sum(points[i][0]*points[(i+1)%n][1]-points[(i+1)%n][0]*points[i][1] for i in range(n))) > 1e-8

def valid_thresholds(warning, alert, duration, recovery):
    return (isinstance(warning,int) and not isinstance(warning,bool) and isinstance(alert,int) and not isinstance(alert,bool)
            and warning >= 1 and alert > warning and alert <= 10000
            and isinstance(duration,(int,float)) and 0.1 <= duration <= 3600
            and isinstance(recovery,(int,float)) and 0.1 <= recovery <= 3600)

def valid_upload(filename, size, limit=250*1024*1024):
    from pathlib import Path
    return Path(filename or '').suffix.lower() in ('.mp4','.mov','.webm','.avi','.m4v') and 0 < size <= limit

@dataclass
class ZoneMonitor:
    warning: int = 3
    alert: int = 4
    duration: float = 5.0
    recovery: float = 5.0
    state: str = 'below'
    pending_since: Optional[float] = None
    recovery_since: Optional[float] = None
    incident_open: bool = False
    peak: int = 0
    def update(self, count, now, active_id=None):
        created = resolved = False
        if count >= self.alert:
            self.recovery_since=None
            if self.incident_open:
                self.state='alert'; self.peak=max(self.peak,count)
            elif self.pending_since is None:
                self.pending_since=now; self.state='warning'
            elif now-self.pending_since >= self.duration:
                self.incident_open=True; self.peak=count; self.state='alert'; created=True
        else:
            self.pending_since=None
            if self.incident_open:
                if count < self.warning:
                    if self.recovery_since is None: self.recovery_since=now
                    self.state='recovering'
                    if now-self.recovery_since >= self.recovery:
                        self.incident_open=False; self.state='warning' if count >= self.warning else 'below'; self.recovery_since=None; resolved=True
                else:
                    self.recovery_since=None; self.state='alert'; self.peak=max(self.peak,count)
            else: self.state='warning' if count>=self.warning else 'below'
        return {'state':self.state,'created':created,'resolved':resolved,'pending':None if self.pending_since is None else max(0,self.duration-(now-self.pending_since))}


def compute_optical_flow_metrics(prev_gray, curr_gray):
    """Compute mean motion magnitude and axial directional turbulence via Farneback optical flow.

    Uses doubled-angle (nematic/axial) coherence R_axial = |mean(exp(i*2*theta))| so that
    normal two-way corridor foot traffic (theta and theta + pi) scores low turbulence,
    whereas chaotic multi-directional scattering scores high turbulence.
    """
    import cv2
    import numpy as np
    if prev_gray is None or curr_gray is None or prev_gray.shape != curr_gray.shape:
        return {'flow_speed': 0.0, 'turbulence': 0.0, 'unusual_movement': False}
    flow = cv2.calcOpticalFlowFarneback(
        prev_gray, curr_gray, None, 0.5, 3, 15, 3, 5, 1.2, 0
    )
    mag, ang = cv2.cartToPolar(flow[..., 0], flow[..., 1])
    mean_speed = float(np.mean(mag))
    moving = mag > 0.5
    if int(np.sum(moving)) < 15:
        turbulence = 0.0
    else:
        vx2 = np.cos(2.0 * ang[moving])
        vy2 = np.sin(2.0 * ang[moving])
        r_axial = float(np.hypot(np.mean(vx2), np.mean(vy2)))
        turbulence = round(max(0.0, min(1.0, 1.0 - r_axial)), 3)
    return {
        'flow_speed': round(mean_speed, 3),
        'turbulence': turbulence,
        'unusual_movement': bool(turbulence >= 0.65 and mean_speed >= 1.2),
    }
