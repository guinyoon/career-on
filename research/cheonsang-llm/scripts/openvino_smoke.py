import json
import numpy as np
import openvino as ov

core = ov.Core()
result = {"openvino_version": ov.__version__, "available_devices": []}
for device in core.available_devices:
    item = {"device": device}
    try:
        item["full_name"] = str(core.get_property(device, "FULL_DEVICE_NAME"))
    except Exception as exc:
        item["name_error"] = str(exc)
    result["available_devices"].append(item)

x = ov.opset13.parameter([1, 4], ov.Type.f32, name="x")
y = ov.opset13.relu(x)
model = ov.Model([y], [x], "cheonsang_relu_smoke")
input_data = np.array([[-2.0, -1.0, 1.0, 3.0]], dtype=np.float32)
result["compile_tests"] = {}
for device in core.available_devices:
    try:
        compiled = core.compile_model(model, device)
        output = compiled([input_data])[compiled.output(0)]
        result["compile_tests"][device] = {
            "status": "PASS",
            "output": output.tolist(),
            "expected": [[0.0, 0.0, 1.0, 3.0]],
            "correct": bool(np.allclose(output, [[0.0, 0.0, 1.0, 3.0]])),
        }
    except Exception as exc:
        result["compile_tests"][device] = {"status": "FAIL", "error": str(exc)[:1200]}
print(json.dumps(result, indent=2))
