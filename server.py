import os
import time
import json
import math
import hashlib
import logging
from flask import Flask, request, render_template, send_from_directory, make_response, jsonify

app = Flask(__name__)
logging.basicConfig(level=logging.DEBUG)

GH_INPUT_ALIASES = {
    'A_total': ['A_total'],
    'A_living': ['A_living'],
    'A_kitchen': ['A_kitchen'],
    'A_bed1': ['A_bed1', 'A_bedroom'],
    'A_bath': ['A_bath', 'A_bathroom']
}
MODEL_FILE_NAME = 'test_python1.3dm'


def file_sha1(file_path):
    hasher = hashlib.sha1()
    with open(file_path, 'rb') as f:
        while True:
            chunk = f.read(1024 * 1024)
            if not chunk:
                break
            hasher.update(chunk)
    return hasher.hexdigest()

def build_model_meta():
    model_path = os.path.join(app.root_path, MODEL_FILE_NAME)
    if not os.path.exists(model_path):
        return {
            "exists": False,
            "path": MODEL_FILE_NAME,
            "absolute_path": model_path,
            "mtime": None,
            "size": None,
            "signature": None
        }
    stat = os.stat(model_path)
    mtime = stat.st_mtime
    mtime_ns = stat.st_mtime_ns
    size = stat.st_size
    sha1 = file_sha1(model_path)
    signature = f"{mtime_ns}:{size}:{sha1}"
    return {
        "exists": True,
        "path": MODEL_FILE_NAME,
        "absolute_path": model_path,
        "mtime": mtime,
        "size": size,
        "sha1": sha1,
        "signature": signature
    }

@app.after_request
def add_response_headers(response):
    if request.path.startswith('/api/'):
        response.headers['Access-Control-Allow-Origin'] = '*'
        response.headers['Access-Control-Allow-Headers'] = 'Content-Type'
        response.headers['Access-Control-Allow-Methods'] = 'GET,POST,OPTIONS'
    if request.path in ('/', '/index.html', '/styles.css', '/script.js'):
        response.headers['Cache-Control'] = 'no-cache, no-store, must-revalidate'
        response.headers['Pragma'] = 'no-cache'
        response.headers['Expires'] = '0'
    return response

def wait_for_file(file_path, timeout=30):
    start_time = time.time()
    while not os.path.exists(file_path):
        if time.time() - start_time > timeout:
            logging.error(f"Timeout waiting for file: {file_path}")
            return False
        time.sleep(1)
    return True

def rect_pts(x, y, w, h):
    """Return 5 [x,y] points for a closed rectangle (last == first)."""
    return [
        [round(x,     4), round(y,     4)],
        [round(x + w, 4), round(y,     4)],
        [round(x + w, 4), round(y + h, 4)],
        [round(x,     4), round(y + h, 4)],
        [round(x,     4), round(y,     4)],
    ]

def compute_layout(at, al, ak, ab, ath):
    """
    Pure-Python replication of the GH layout logic.
    Returns { curves, warning }
    curves = list of { pts, type, label }
    """
    warnings = []

    ASPECT  = 1.2
    total_h = math.sqrt(at / ASPECT) if at > 0 else 0.0
    total_w = total_h * ASPECT

    room_sum = al + ak + ab + ath
    if at > 0 and room_sum > at:
        warnings.append(
            "WARNING: rooms sum ({}) exceeds A_total ({})".format(
                round(room_sum, 1), round(at, 1)
            )
        )

    ROW1_H = total_h * 0.65
    ROW2_H = total_h - ROW1_H

    bw     = (ab  / ROW1_H) if ab  > 0 and ROW1_H > 0 else 0.0
    lw     = (al  / ROW1_H) if al  > 0 and ROW1_H > 0 else 0.0
    kw     = (ak  / ROW1_H) if ak  > 0 and ROW1_H > 0 else 0.0
    bath_w = (ath / ROW2_H) if ath > 0 and ROW2_H > 0 else 0.0

    bed1_x    = 0.0
    living_x  = bed1_x   + bw
    kitchen_x = living_x + lw
    bath_x    = 0.0
    bath_y    = ROW1_H

    if total_w > 0:
        if kitchen_x + kw > total_w + 0.01:
            warnings.append(
                "WARNING: rooms overflow right wall by {} units".format(
                    round(kitchen_x + kw - total_w, 2)
                )
            )
        if bath_w > bw + 0.01:
            warnings.append("WARNING: bath wider than bedroom zone")

    curves = []

    if total_w > 0 and total_h > 0:
        curves.append({
            "pts":   rect_pts(0, 0, total_w, total_h),
            "type":  "boundary",
            "label": "总面积 {}m²".format(round(at, 1))
        })

    room_defs = [
        (bed1_x,    0,      bw,     ROW1_H, "卧室",  round(ab,  1)),
        (living_x,  0,      lw,     ROW1_H, "客厅",  round(al,  1)),
        (kitchen_x, 0,      kw,     ROW1_H, "厨房",  round(ak,  1)),
        (bath_x,    bath_y, bath_w, ROW2_H, "卫生间", round(ath, 1)),
    ]

    for (rx, ry, rw, rh, name, area) in room_defs:
        if rw > 0 and rh > 0:
            curves.append({
                "pts":   rect_pts(rx, ry, rw, rh),
                "type":  "room",
                "label": "{} {}m²".format(name, area)
            })

    return {
        "curves":  curves,
        "warning": "\n".join(warnings) if warnings else "OK"
    }


# ── NEW: instant compute endpoint (no GH / Rhino Compute needed) ─────────────
@app.route('/api/compute', methods=['POST', 'OPTIONS'])
def api_compute():
    if request.method == 'OPTIONS':
        return '', 204
    body = request.get_json(force=True) or {}
    try:
        at  = float(body.get('A_total',   0))
        al  = float(body.get('A_living',  0))
        ak  = float(body.get('A_kitchen', 0))
        ab  = float(body.get('A_bed1',    0))
        ath = float(body.get('A_bath',    0))
    except (TypeError, ValueError) as e:
        return jsonify({"ok": False, "error": str(e)}), 400

    result = compute_layout(at, al, ak, ab, ath)
    return jsonify({"ok": True, **result})


# ── Existing routes (unchanged) ───────────────────────────────────────────────
@app.route('/')
def index():
    logging.debug("Rendering root index.html page.")
    return send_from_directory('.', 'index.html')

@app.route('/index.html')
def root_index_file():
    return send_from_directory('.', 'index.html')

@app.route('/styles.css')
def root_styles_file():
    return send_from_directory('.', 'styles.css')

@app.route('/script.js')
def root_script_file():
    return send_from_directory('.', 'script.js')

@app.route('/test_python1.3dm')
def root_model_file():
    return send_from_directory('.', 'test_python1.3dm')

@app.route('/api/model-meta', methods=['GET'])
def model_meta():
    return jsonify({"ok": True, **build_model_meta()})

@app.route('/api/grasshopper-inputs', methods=['POST'])
def grasshopper_inputs():
    payload = request.get_json(silent=True) or {}
    parsed = {}
    model_meta_before = build_model_meta()

    for canonical_key, alias_keys in GH_INPUT_ALIASES.items():
        matched_key = next((k for k in alias_keys if k in payload), None)
        if matched_key is None:
            return jsonify({"ok": False, "error": f"missing key: {canonical_key}"}), 400
        try:
            parsed[canonical_key] = float(payload[matched_key])
        except (TypeError, ValueError):
            return jsonify({"ok": False, "error": f"invalid number for key: {matched_key}"}), 400

    static_dir = os.path.join(app.root_path, 'static')
    os.makedirs(static_dir, exist_ok=True)

    json_path = os.path.join(static_dir, 'gh_inputs.json')
    with open(json_path, 'w') as f:
        json.dump(parsed, f, ensure_ascii=False)

    for canonical_key, alias_keys in GH_INPUT_ALIASES.items():
        value = parsed[canonical_key]
        output_file_names = {canonical_key, *alias_keys}
        for output_key in output_file_names:
            value_path = os.path.join(static_dir, f'{output_key}.txt')
            with open(value_path, 'w') as f:
                f.write(str(value))

    trigger_data = {
        "requested_at": time.time(),
        "saved_at": time.strftime('%Y-%m-%d %H:%M:%S'),
        "inputs": parsed
    }
    trigger_path = os.path.join(static_dir, 'gh_trigger.json')
    with open(trigger_path, 'w') as f:
        json.dump(trigger_data, f, ensure_ascii=False)

    saved_at = time.strftime('%H:%M:%S')
    return jsonify({
        "ok": True,
        "saved_at": saved_at,
        "path": "static/gh_inputs.json",
        "trigger": "static/gh_trigger.json",
        "expected_model_path": model_meta_before.get("absolute_path"),
        "model_signature": model_meta_before.get("signature"),
        "model_mtime": model_meta_before.get("mtime")
    })

@app.route('/store')
def next_page():
    return render_template('description.html', image_path="", form_data={})

@app.route('/static/<path:filename>')
def static_files(filename):
    response = make_response(send_from_directory('static', filename))
    response.headers['Cache-Control'] = 'no-cache, no-store, must-revalidate'
    response.headers['Pragma'] = 'no-cache'
    response.headers['Expires'] = '0'
    return response

@app.route('/', methods=['POST'])
def submit():
    try:
        form_data = request.form.to_dict()
        logging.debug(f"Received form data: {form_data}")

        if 'config_x_range' in form_data and form_data.get('data_type') == 'config':
            room_number = form_data.get('room_x_range', "0")
            output_data = {
                "config_room_value": room_number,
                "config_corridor_value": form_data.get('config_x_range', "0"),
                "config_rack_value": form_data.get('config_y_range', "0")
            }
            config_data_file = os.path.join('static', f'{room_number}config.txt')
            try:
                with open(config_data_file, 'w') as f:
                    json.dump(output_data, f)
                logging.info(f"Saved configuration data to {config_data_file}.")
            except Exception as file_error:
                logging.error(f"Error writing to {config_data_file}: {file_error}")
                raise
        else:
            logging.warning("Unknown or incomplete form submission detected.")

        screenshot_file = 'static/screenshot.jpg'
        if os.path.exists(screenshot_file):
            os.remove(screenshot_file)
            logging.debug(f"Removed old screenshot: {screenshot_file}")

        if not wait_for_file(screenshot_file, timeout=30):
            raise FileNotFoundError("Screenshot was not created in time.")

        return render_template('index.html', image_path=screenshot_file, form_data=form_data)

    except Exception as e:
        logging.error(f"Error processing request: {e}")
        return render_template('index.html', image_path="", form_data=form_data, error=str(e))

if __name__ == '__main__':
    app.run(debug=True, host='127.0.0.1', port=5000)