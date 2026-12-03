"""Bilingual (English & Hindi) public safety advisory generator.

All generated messages start as 'draft' and MUST be reviewed and approved by an
authorised human operator before publication. Never instructs crowds to run,
push, rush, or use unverified evacuation routes.
"""
from typing import Dict


TEMPLATES = {
    'normal': {
        'severity': 'info',
        'en': 'Welcome to {event_name}. Please use designated entry gates, keep walkways clear around {zone_name}, and follow instructions from authorised venue personnel.',
        'hi': '{event_name} में आपका स्वागत है। कृपया निर्धारित प्रवेश द्वारों का उपयोग करें, {zone_name} के आसपास के रास्ते खाली रखें और अधिकृत स्थल कर्मियों के निर्देशों का पालन करें।',
    },
    'warning': {
        'severity': 'warning',
        'en': 'Moderate crowding is currently observed near {zone_name} at {event_name}. Visitors are requested to move calmly, avoid pausing in narrow passages, and use alternate marked gates.',
        'hi': '{event_name} के {zone_name} क्षेत्र में वर्तमान में मध्यम भीड़ देखी जा रही है। आगंतुकों से अनुरोध है कि शांतिपूर्वक चलें, संकरे रास्तों पर न रुकें और वैकल्पिक चिन्हित द्वारों का उपयोग करें।',
    },
    'critical': {
        'severity': 'critical',
        'en': 'High crowd density is reported near {zone_name} at {event_name}. Please pause before entering this area, follow instructions from authorised personnel on site, and seek assistance from nearby event staff if needed.',
        'hi': '{event_name} के {zone_name} क्षेत्र के पास अधिक भीड़ दर्ज की गई है। कृपया इस क्षेत्र में प्रवेश करने से पहले प्रतीक्षा करें, मौके पर मौजूद अधिकृत कर्मियों के निर्देशों का पालन करें और आवश्यकता होने पर नजदीकी सहायता केंद्र से संपर्क करें।',
    },
}


def generate_bilingual_advisory(event_name: str, zone_name: str, severity: str = 'warning') -> Dict[str, str]:
    key = severity if severity in TEMPLATES else 'warning'
    tpl = TEMPLATES[key]
    ev = event_name.strip() or 'the venue'
    zn = zone_name.strip() or 'the main concourse'
    return {
        'severity': tpl['severity'],
        'message_en': tpl['en'].format(event_name=ev, zone_name=zn),
        'message_hi': tpl['hi'].format(event_name=ev, zone_name=zn),
    }
