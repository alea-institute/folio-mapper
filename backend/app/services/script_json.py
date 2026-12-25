"""JSON inside the script elements of an HTML report."""

import json


def json_for_script(data: object) -> str:
    """Write JSON for a script element, whatever markup the labels hold.

    A browser looks for tags in there before it reads the JSON. "</script>" would
    end the element too early, and "<!--<script>" would keep it from ending.
    """
    text = json.dumps(data, ensure_ascii=False)
    return text.replace("</", "<\\/").replace("<!--", "\\u003c!--")
