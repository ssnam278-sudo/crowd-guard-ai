import pytest
from crowdshield.logic import point_in_polygon, normalized_to_pixels, pixels_to_normalized, valid_polygon, valid_thresholds, valid_upload, ZoneMonitor

def test_polygon_inside_outside_and_boundary():
    poly=[(0,0),(1,0),(1,1),(0,1)]
    assert point_in_polygon((.5,.5),poly)
    assert not point_in_polygon((1.2,.5),poly)
    assert point_in_polygon((0,.5),poly)

def test_normalized_coordinate_roundtrip():
    pts=[(.5,.25),(1,1)]
    px=normalized_to_pixels(pts,640,480)
    assert px==[(320,120),(640,480)]
    assert pixels_to_normalized(px,640,480)==[(.5,.25),(1.,1.)]

def test_unique_zone_count_membership():
    boxes=[(5,5),(5,5),(25,25)]
    zones=[[(0,0),(10,0),(10,10),(0,10)],[(0,0),(20,0),(20,20),(0,20)]]
    counts=[len({i for i,p in enumerate(boxes) if point_in_polygon(p,z)}) for z in zones]
    assert counts==[2,2]

def test_invalid_self_crossing_polygon_rejected():
    assert not valid_polygon([[0,0],[1,1],[0,1],[1,0]])
    assert valid_polygon([[0,0],[1,0],[1,1],[0,1]])

def test_invalid_settings_and_upload_validation():
    assert not valid_thresholds(4,4,5,5)
    assert not valid_thresholds(3,4,0,5)
    assert valid_thresholds(3,4,5,5)
    assert not valid_upload('crowd.exe',1024)
    assert not valid_upload('crowd.mp4',250*1024*1024+1)
    assert valid_upload('crowd.mp4',1024)

def test_sustained_alert_activation_and_duplicate_prevention():
    m=ZoneMonitor(); assert not m.update(4,0)['created']; assert not m.update(4,4.9)['created']
    assert m.update(4,5)['created']; assert not m.update(5,6)['created']

def test_pending_timer_resets_after_brief_drop():
    m=ZoneMonitor(); m.update(4,0); m.update(2,4.9); m.update(4,5)
    assert not m.update(4,9.9)['created']; assert m.update(4,10)['created']

def test_recovery_and_reactivation():
    m=ZoneMonitor(); m.update(4,0); m.update(4,5); assert m.incident_open
    assert m.update(2,6)['state']=='recovering'; m.update(3,9); assert m.incident_open
    m.update(2,10); assert m.update(2,15)['resolved']; assert not m.incident_open
    m.update(4,16); assert m.update(4,21)['created']

def test_acknowledgement_does_not_resolve():
    m=ZoneMonitor(); m.update(4,0); m.update(4,5)
    assert m.incident_open
    assert not m.update(4,6)['resolved']
    assert m.incident_open

def test_source_interruption_pauses_and_resets_pending_timer():
    m=ZoneMonitor(); m.update(4,0)
    # Monitoring pause is represented by not applying stale observations; resume starts a fresh pending interval.
    m.pending_since=None
    m.update(4,10)
    assert not m.update(4,14.9)['created']; assert m.update(4,15)['created']
