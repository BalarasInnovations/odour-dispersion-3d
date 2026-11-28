import struct
import json
import os
import math

def build_glb(meshes, materials_list, output_path):
    """
    Constructs a valid binary glTF 2.0 (.glb) file with PBR materials.
    meshes: list of dicts with:
      'positions': [(x,y,z), ...]
      'normals': [(nx,ny,nz), ...]
      'indices': [i0, i1, i2, ...]
      'material_idx': int
    materials_list: list of dicts with:
      'name': str,
      'pbrMetallicRoughness': dict
    """
    binary_data = bytearray()
    buffer_views = []
    accessors = []
    gltf_meshes = []
    
    for mesh in meshes:
        pos_data = bytearray()
        norm_data = bytearray()
        idx_data = bytearray()
        
        min_pos = [float('inf')]*3
        max_pos = [float('-inf')]*3
        
        for p in mesh['positions']:
            pos_data += struct.pack('<fff', p[0], p[1], p[2])
            for i in range(3):
                min_pos[i] = min(min_pos[i], p[i])
                max_pos[i] = max(max_pos[i], p[i])
                
        min_norm = [float('inf')]*3
        max_norm = [float('-inf')]*3
        for n in mesh['normals']:
            norm_data += struct.pack('<fff', n[0], n[1], n[2])
            for i in range(3):
                min_norm[i] = min(min_norm[i], n[i])
                max_norm[i] = max(max_norm[i], n[i])
            
        max_idx = 0
        min_idx = float('inf')
        for idx in mesh['indices']:
            idx_data += struct.pack('<H', idx) # unsigned short
            max_idx = max(max_idx, idx)
            min_idx = min(min_idx, idx)
            
        while len(binary_data) % 4 != 0:
            binary_data.append(0)
        pos_offset = len(binary_data)
        binary_data.extend(pos_data)
        
        while len(binary_data) % 4 != 0:
            binary_data.append(0)
        norm_offset = len(binary_data)
        binary_data.extend(norm_data)
        
        while len(binary_data) % 4 != 0:
            binary_data.append(0)
        idx_offset = len(binary_data)
        binary_data.extend(idx_data)
        
        bv_pos_idx = len(buffer_views)
        buffer_views.append({
            "buffer": 0,
            "byteOffset": pos_offset,
            "byteLength": len(pos_data),
            "target": 34962 # ARRAY_BUFFER
        })
        
        bv_norm_idx = len(buffer_views)
        buffer_views.append({
            "buffer": 0,
            "byteOffset": norm_offset,
            "byteLength": len(norm_data),
            "target": 34962 # ARRAY_BUFFER
        })
        
        bv_idx_idx = len(buffer_views)
        buffer_views.append({
            "buffer": 0,
            "byteOffset": idx_offset,
            "byteLength": len(idx_data),
            "target": 34963 # ELEMENT_ARRAY_BUFFER
        })
        
        acc_pos_idx = len(accessors)
        accessors.append({
            "bufferView": bv_pos_idx,
            "byteOffset": 0,
            "componentType": 5126, # FLOAT
            "count": len(mesh['positions']),
            "type": "VEC3",
            "max": max_pos,
            "min": min_pos
        })
        
        acc_norm_idx = len(accessors)
        accessors.append({
            "bufferView": bv_norm_idx,
            "byteOffset": 0,
            "componentType": 5126, # FLOAT
            "count": len(mesh['normals']),
            "type": "VEC3",
            "max": max_norm,
            "min": min_norm
        })
        
        acc_idx_idx = len(accessors)
        accessors.append({
            "bufferView": bv_idx_idx,
            "byteOffset": 0,
            "componentType": 5123, # UNSIGNED_SHORT
            "count": len(mesh['indices']),
            "type": "SCALAR",
            "max": [max_idx],
            "min": [min_idx if min_idx != float('inf') else 0]
        })
        
        gltf_meshes.append({
            "primitives": [{
                "attributes": {
                    "POSITION": acc_pos_idx,
                    "NORMAL": acc_norm_idx
                },
                "indices": acc_idx_idx,
                "material": mesh['material_idx']
            }]
        })
        
    nodes = []
    for i in range(len(gltf_meshes)):
        nodes.append({"mesh": i})
        
    gltf_json = {
        "asset": {"version": "2.0", "generator": "Antigravity-LOD4-Architectural-Engine"},
        "scene": 0,
        "scenes": [{"nodes": list(range(len(nodes)))}],
        "nodes": nodes,
        "meshes": gltf_meshes,
        "materials": materials_list,
        "accessors": accessors,
        "bufferViews": buffer_views,
        "buffers": [{"byteLength": len(binary_data)}]
    }
    
    json_bytes = json.dumps(gltf_json, separators=(',', ':')).encode('utf-8')
    while len(json_bytes) % 4 != 0:
        json_bytes += b' '
        
    while len(binary_data) % 4 != 0:
        binary_data.append(0)
        
    total_length = 12 + 8 + len(json_bytes) + 8 + len(binary_data)
    
    with open(output_path, 'wb') as f:
        f.write(b'glTF')
        f.write(struct.pack('<I', 2))
        f.write(struct.pack('<I', total_length))
        
        f.write(struct.pack('<I', len(json_bytes)))
        f.write(b'JSON')
        f.write(json_bytes)
        
        f.write(struct.pack('<I', len(binary_data)))
        f.write(b'BIN\x00')
        f.write(binary_data)
        
    print(f"Generated GLB: {output_path} ({len(json_bytes)} bytes JSON, {len(binary_data)} bytes BIN, Total: {total_length} bytes)")

def create_box(cx, cy, cz, dx, dy, dz):
    """Returns positions, normals, indices for a box centered at cx, cz, with bottom at cy"""
    hx, hz = dx / 2.0, dz / 2.0
    y0, y1 = cy, cy + dy
    
    positions = []
    normals = []
    indices = []
    
    faces = [
        ((0, 1, 0), [(cx-hx, y1, cz-hz), (cx+hx, y1, cz-hz), (cx+hx, y1, cz+hz), (cx-hx, y1, cz+hz)]),
        ((0, -1, 0), [(cx-hx, y0, cz+hz), (cx+hx, y0, cz+hz), (cx+hx, y0, cz-hz), (cx-hx, y0, cz-hz)]),
        ((0, 0, 1), [(cx-hx, y0, cz+hz), (cx+hx, y0, cz+hz), (cx+hx, y1, cz+hz), (cx-hx, y1, cz+hz)]),
        ((0, 0, -1), [(cx+hx, y0, cz-hz), (cx-hx, y0, cz-hz), (cx-hx, y1, cz-hz), (cx+hx, y1, cz-hz)]),
        ((1, 0, 0), [(cx+hx, y0, cz+hz), (cx+hx, y0, cz-hz), (cx+hx, y1, cz-hz), (cx+hx, y1, cz+hz)]),
        ((-1, 0, 0), [(cx-hx, y0, cz-hz), (cx-hx, y0, cz+hz), (cx-hx, y1, cz+hz), (cx-hx, y1, cz-hz)]),
    ]
    
    for norm, corners in faces:
        base_idx = len(positions)
        positions.extend(corners)
        normals.extend([norm]*4)
        indices.extend([base_idx, base_idx+1, base_idx+2, base_idx, base_idx+2, base_idx+3])
        
    return positions, normals, indices

def create_cylinder(cx, cy, cz, r_bottom, r_top, height, segments=24):
    positions = []
    normals = []
    indices = []
    y0, y1 = cy, cy + height
    
    for i in range(segments):
        a1 = (2 * math.pi * i) / segments
        a2 = (2 * math.pi * (i + 1)) / segments
        
        cos1, sin1 = math.cos(a1), math.sin(a1)
        cos2, sin2 = math.cos(a2), math.sin(a2)
        
        p0 = (cx + r_bottom * cos1, y0, cz + r_bottom * sin1)
        p1 = (cx + r_bottom * cos2, y0, cz + r_bottom * sin2)
        p2 = (cx + r_top * cos2, y1, cz + r_top * sin2)
        p3 = (cx + r_top * cos1, y1, cz + r_top * sin1)
        
        n1 = (cos1, 0, sin1)
        n2 = (cos2, 0, sin2)
        
        base_idx = len(positions)
        positions.extend([p0, p1, p2, p3])
        normals.extend([n1, n2, n2, n1])
        indices.extend([base_idx, base_idx+1, base_idx+2, base_idx, base_idx+2, base_idx+3])
        
    top_center_idx = len(positions)
    positions.append((cx, y1, cz))
    normals.append((0, 1, 0))
    for i in range(segments):
        a = (2 * math.pi * i) / segments
        positions.append((cx + r_top * math.cos(a), y1, cz + r_top * math.sin(a)))
        normals.append((0, 1, 0))
    for i in range(segments):
        idx1 = top_center_idx + 1 + i
        idx2 = top_center_idx + 1 + ((i + 1) % segments)
        indices.extend([top_center_idx, idx1, idx2])
        
    return positions, normals, indices

# ==============================================================================
# MODEL 1: METRO GENERAL HOSPITAL (LOD3 / LOD4 ARCHITECTURAL COMPLEX)
# ==============================================================================
def generate_hospital_model(output_path):
    materials = [
        # 0: Architectural Concrete / White Panel
        {"name": "WhiteFacade", "pbrMetallicRoughness": {"baseColorFactor": [0.95, 0.96, 0.98, 1.0], "metallicFactor": 0.1, "roughnessFactor": 0.3}},
        # 1: Blue Tint Curtain Glass
        {"name": "CurtainGlass", "pbrMetallicRoughness": {"baseColorFactor": [0.15, 0.45, 0.75, 0.85], "metallicFactor": 0.8, "roughnessFactor": 0.1}},
        # 2: Medical Red Cross & Accent
        {"name": "MedicalRed", "pbrMetallicRoughness": {"baseColorFactor": [0.85, 0.12, 0.12, 1.0], "metallicFactor": 0.2, "roughnessFactor": 0.4}},
        # 3: Dark Asphalt / Roof Deck
        {"name": "RoofDeck", "pbrMetallicRoughness": {"baseColorFactor": [0.25, 0.28, 0.32, 1.0], "metallicFactor": 0.3, "roughnessFactor": 0.7}},
        # 4: HVAC Metal & Equipment
        {"name": "ChillerMetal", "pbrMetallicRoughness": {"baseColorFactor": [0.65, 0.68, 0.72, 1.0], "metallicFactor": 0.7, "roughnessFactor": 0.3}},
        # 5: Helipad Yellow Ring / Markings
        {"name": "HelipadYellow", "pbrMetallicRoughness": {"baseColorFactor": [0.95, 0.80, 0.10, 1.0], "metallicFactor": 0.2, "roughnessFactor": 0.5}}
    ]
    
    meshes = []
    
    # Podia (Base Level 1-2: 100m x 70m x 8m)
    p, n, i = create_box(0, 0, 0, 100, 8, 70)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 0})
    
    # Glass Entrance Lobby Canopy (25m x 5m x 15m)
    p, n, i = create_box(0, 0, 36, 30, 4.5, 12)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 1})
    
    # Main Inpatient Tower (Floors 3-10: 75m x 40m x 32m, height 8 to 40m)
    p, n, i = create_box(-5, 8, -5, 75, 32, 42)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 0})
    
    # Glass Curtain Strips on Front of Main Tower
    for floor_y in range(11, 38, 5):
        p, n, i = create_box(-5, floor_y, 16.5, 72, 3.2, 0.8)
        meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 1})
        
    # Emergency & Diagnostic Wing (Floors 1-4: 45m x 35m x 16m)
    p, n, i = create_box(42, 0, -5, 45, 16, 40)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 0})
    # Emergency Wing glass ribbon
    for floor_y in [3, 8, 12]:
        p, n, i = create_box(42, floor_y, 15.5, 40, 2.5, 0.8)
        meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 1})
        
    # Roof Deck Parapet on Main Tower (Top at 40m)
    p, n, i = create_box(-5, 40, -5, 75, 1.2, 42)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 3})
    
    # Rooftop HVAC Chillers & Air Handlers
    for hx in [-28, -18, -8]:
        p, n, i = create_box(hx, 41.2, -15, 6, 4, 8)
        meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 4})
        
    # Rooftop Helipad Raised Structure (Center at x=14, z=-5, y=41.2)
    p, n, i = create_cylinder(14, 41.2, -5, 12, 12, 1.5, segments=32)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 2})
    
    # Helipad "H" / Center Pad
    p, n, i = create_box(14, 42.7, -5, 3, 0.2, 10)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 5})
    p, n, i = create_box(14, 42.7, -5, 8, 0.2, 3)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 5})
    
    # Prominent Red Medical Cross on South-Facing Tower Facade
    # Vertical arm
    p, n, i = create_box(-5, 30, 16.8, 3.5, 9.0, 0.6)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 2})
    # Horizontal arm
    p, n, i = create_box(-5, 30, 16.8, 9.0, 3.5, 0.6)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 2})
    
    build_glb(meshes, materials, output_path)

# ==============================================================================
# MODEL 2: 45M INDUSTRIAL CHIMNEY & FACTORY EMISSION PLATFORMS (LOD3 / LOD4)
# ==============================================================================
def generate_chimney_model(output_path):
    materials = [
        # 0: Industrial Red Fluted Stack Steel
        {"name": "StackRed", "pbrMetallicRoughness": {"baseColorFactor": [0.85, 0.20, 0.15, 1.0], "metallicFactor": 0.4, "roughnessFactor": 0.4}},
        # 1: Aviation White Stripe
        {"name": "StackWhite", "pbrMetallicRoughness": {"baseColorFactor": [0.95, 0.95, 0.95, 1.0], "metallicFactor": 0.3, "roughnessFactor": 0.4}},
        # 2: Galvanized Steel Catwalk / Platforms
        {"name": "GalvanizedSteel", "pbrMetallicRoughness": {"baseColorFactor": [0.55, 0.60, 0.65, 1.0], "metallicFactor": 0.85, "roughnessFactor": 0.25}},
        # 3: Industrial Concrete Pedestal
        {"name": "ConcreteBase", "pbrMetallicRoughness": {"baseColorFactor": [0.45, 0.46, 0.48, 1.0], "metallicFactor": 0.1, "roughnessFactor": 0.8}}
    ]
    
    meshes = []
    
    # Hexagonal Concrete Foundation (12m diameter, 4m height)
    p, n, i = create_cylinder(0, 0, 0, 6.0, 5.5, 4.0, segments=12)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 3})
    
    # 45m Tapered Chimney Stack in 5 Alternating Aviation Warning Bands
    bands = [
        (4.0, 8.0, 4.0, 3.6, 0),    # Red band 4m-12m
        (12.0, 8.0, 3.6, 3.2, 1),   # White band 12m-20m
        (20.0, 8.0, 3.2, 2.8, 0),   # Red band 20m-28m
        (28.0, 8.0, 2.8, 2.4, 1),   # White band 28m-36m
        (36.0, 9.0, 2.4, 2.0, 0)    # Red top band 36m-45m
    ]
    
    for y_start, h, r_bot, r_top, mat in bands:
        p, n, i = create_cylinder(0, y_start, 0, r_bot, r_top, h, segments=28)
        meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': mat})
        
    # Maintenance Walkway Platforms (Catwalk rings) with Safety Railings at 20m and 36m
    for plat_y in [20.0, 36.0]:
        # Walkway grating ring
        p, n, i = create_cylinder(0, plat_y, 0, 4.5, 4.5, 0.5, segments=28)
        meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 2})
        # Handrail rim
        p, n, i = create_cylinder(0, plat_y + 0.5, 0, 4.4, 4.4, 1.1, segments=28)
        meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 2})
        
    # Continuous Vertical Caged Access Ladder up the Stack Side
    p, n, i = create_box(2.6, 4.0, 0, 0.4, 41.0, 0.8)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 2})
    
    build_glb(meshes, materials, output_path)

# ==============================================================================
# MODEL 3: INDUSTRIAL PROCESSING SHED & CHEMICAL SILOS (LOD3 / LOD4)
# ==============================================================================
def generate_factory_complex_model(output_path):
    materials = [
        # 0: Corrugated Blue Industrial Wall Cladding
        {"name": "CorrugatedBlue", "pbrMetallicRoughness": {"baseColorFactor": [0.12, 0.32, 0.52, 1.0], "metallicFactor": 0.4, "roughnessFactor": 0.4}},
        # 1: Corrugated Off-White Roof Panels
        {"name": "RoofPanels", "pbrMetallicRoughness": {"baseColorFactor": [0.85, 0.88, 0.90, 1.0], "metallicFactor": 0.3, "roughnessFactor": 0.5}},
        # 2: Stainless Steel Storage Silos
        {"name": "StainlessSilo", "pbrMetallicRoughness": {"baseColorFactor": [0.80, 0.85, 0.90, 1.0], "metallicFactor": 0.9, "roughnessFactor": 0.15}},
        # 3: Industrial High-Bay Roll-Up Doors
        {"name": "RollUpDoor", "pbrMetallicRoughness": {"baseColorFactor": [0.90, 0.60, 0.15, 1.0], "metallicFactor": 0.5, "roughnessFactor": 0.3}}
    ]
    
    meshes = []
    
    # Main Production Hall (80m x 45m x 18m)
    p, n, i = create_box(0, 0, 0, 80, 18, 45)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 0})
    
    # Pitched Monitor Roof Structure
    p, n, i = create_box(0, 18, 0, 76, 4, 38)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 1})
    
    # 3 Large Industrial Loading Bay Doors (Front facade)
    for door_x in [-25, 0, 25]:
        p, n, i = create_box(door_x, 0, 23.0, 9, 8, 0.5)
        meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 3})
        
    # Bank of 4 Vertical Stainless Chemical/Slurry Storage Silos (Adjacent to factory)
    for idx, sx in enumerate([48, 56, 64, 72]):
        # Silo cylinder (6m diameter, 20m tall)
        p, n, i = create_cylinder(sx, 0, -10, 3.0, 3.0, 18.0, segments=24)
        meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 2})
        # Conical roof cap
        p, n, i = create_cylinder(sx, 18.0, -10, 3.0, 0.2, 2.5, segments=24)
        meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 2})
        
    build_glb(meshes, materials, output_path)

# ==============================================================================
# MODEL 4: INTERNATIONAL MODEL SCHOOL & SPORTS CAMPUS (LOD3 / LOD4)
# ==============================================================================
def generate_school_model(output_path):
    materials = [
        # 0: School Terracotta / Warm Brick Wall
        {"name": "WarmBrick", "pbrMetallicRoughness": {"baseColorFactor": [0.82, 0.45, 0.22, 1.0], "metallicFactor": 0.1, "roughnessFactor": 0.7}},
        # 1: Clean Architectural Concrete Accent
        {"name": "ConcreteTrim", "pbrMetallicRoughness": {"baseColorFactor": [0.92, 0.92, 0.90, 1.0], "metallicFactor": 0.15, "roughnessFactor": 0.4}},
        # 2: Classroom Window Glazing Strips
        {"name": "SchoolGlass", "pbrMetallicRoughness": {"baseColorFactor": [0.20, 0.55, 0.85, 0.85], "metallicFactor": 0.8, "roughnessFactor": 0.1}},
        # 3: Pitched Sloped Tile Roof (Red/Orange clay tile)
        {"name": "PitchedRoof", "pbrMetallicRoughness": {"baseColorFactor": [0.68, 0.24, 0.18, 1.0], "metallicFactor": 0.1, "roughnessFactor": 0.6}},
        # 4: Indoor Sports Arena Barrel / Dome Roof (Curved Metal)
        {"name": "GymRoofMetal", "pbrMetallicRoughness": {"baseColorFactor": [0.35, 0.65, 0.75, 1.0], "metallicFactor": 0.6, "roughnessFactor": 0.3}},
        # 5: Clock Tower / Bell Tower Accent (Copper/Bronze)
        {"name": "ClockBronze", "pbrMetallicRoughness": {"baseColorFactor": [0.88, 0.72, 0.35, 1.0], "metallicFactor": 0.7, "roughnessFactor": 0.3}}
    ]
    
    meshes = []
    
    # Academic Main Wing (East-West: 85m x 30m x 18m)
    p, n, i = create_box(0, 0, 0, 85, 18, 30)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 0})
    
    # Classroom Window Rows (Front & Back, 3 floors)
    for fl_y in [3, 8, 13]:
        p, n, i = create_box(0, fl_y, 15.2, 80, 2.4, 0.6)
        meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 2})
        p, n, i = create_box(0, fl_y, -15.2, 80, 2.4, 0.6)
        meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 2})
        
    # Academic Sloped Pitched Roof
    p, n, i = create_box(0, 18, 0, 89, 4.5, 34)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 3})
    
    # North-South Library & STEM Laboratory Wing (L-shape connector: 32m x 25m x 15m)
    p, n, i = create_box(-35, 0, 25, 30, 15, 25)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 0})
    # STEM Wing Windows
    for fl_y in [3, 8]:
        p, n, i = create_box(-35, fl_y, 37.7, 26, 2.2, 0.6)
        meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 2})
    p, n, i = create_box(-35, 15, 25, 33, 3.5, 28)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 3})
    
    # Central Clock & Campanile Tower (6m x 6m x 32m)
    p, n, i = create_box(0, 18, 0, 8, 14, 8)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 1})
    # Clock dials (Front & Back)
    p, n, i = create_cylinder(0, 27, 4.2, 1.8, 1.8, 0.4, segments=20)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 5})
    # Spire
    p, n, i = create_cylinder(0, 32, 0, 3.8, 0.2, 5.0, segments=16)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 5})
    
    # Indoor Sports Gymnasium & Swimming Arena (50m x 35m x 14m)
    p, n, i = create_box(52, 0, 5, 45, 12, 35)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 1})
    # Gym Barrel/Curved Roof
    p, n, i = create_cylinder(52, 12, 5, 18, 18, 3.5, segments=28)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 4})
    
    build_glb(meshes, materials, output_path)

# ==============================================================================
# MODEL 5: CITY CENTER COMMERCIAL MALL & METRO TRANSIT HUB (LOD3 / LOD4)
# ==============================================================================
def generate_mall_model(output_path):
    materials = [
        # 0: Modern Mall Stone / Terrazzo Facade
        {"name": "MallFacade", "pbrMetallicRoughness": {"baseColorFactor": [0.90, 0.90, 0.92, 1.0], "metallicFactor": 0.15, "roughnessFactor": 0.35}},
        # 1: Expansive Curved Glass Atrium Skylight
        {"name": "AtriumGlass", "pbrMetallicRoughness": {"baseColorFactor": [0.10, 0.60, 0.80, 0.80], "metallicFactor": 0.85, "roughnessFactor": 0.08}},
        # 2: Retail Brand Display Windows / Storefronts
        {"name": "StorefrontDisplay", "pbrMetallicRoughness": {"baseColorFactor": [0.95, 0.82, 0.30, 0.9], "metallicFactor": 0.4, "roughnessFactor": 0.2}},
        # 3: Rooftop Cinema Multiplex & Plant Deck
        {"name": "MultiplexBox", "pbrMetallicRoughness": {"baseColorFactor": [0.18, 0.20, 0.25, 1.0], "metallicFactor": 0.5, "roughnessFactor": 0.5}},
        # 4: Entrance Canopy / Copper Architectural Bracing
        {"name": "CanopyMetal", "pbrMetallicRoughness": {"baseColorFactor": [0.85, 0.45, 0.15, 1.0], "metallicFactor": 0.8, "roughnessFactor": 0.25}},
        # 5: Rooftop HVAC Chillers & Solar Array
        {"name": "RooftopSolar", "pbrMetallicRoughness": {"baseColorFactor": [0.12, 0.18, 0.35, 1.0], "metallicFactor": 0.7, "roughnessFactor": 0.2}}
    ]
    
    meshes = []
    
    # Main Multi-Level Retail Podium (120m x 80m x 16m)
    p, n, i = create_box(0, 0, 0, 120, 16, 80)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 0})
    
    # Ground & 1st Floor Continuous Glass Display Arcade (Front & Sides)
    p, n, i = create_box(0, 1.5, 40.5, 112, 7.0, 0.8)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 2})
    p, n, i = create_box(-60.5, 1.5, 0, 0.8, 7.0, 72)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 2})
    p, n, i = create_box(60.5, 1.5, 0, 0.8, 7.0, 72)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 2})
    
    # Grand Central Atrium Glass Dome / Vault (45m x 30m x 8m on roof)
    p, n, i = create_cylinder(0, 16, 0, 22, 16, 7.0, segments=32)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 1})
    
    # Rooftop Multiplex Cinema Block (Rear Wing: 55m x 40m x 12m, elevation 16 to 28m)
    p, n, i = create_box(-28, 16, -18, 55, 12, 38)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 3})
    
    # Rooftop Solar PV Canopy Panels
    for sx in [15, 30, 45]:
        p, n, i = create_box(sx, 17.5, -18, 10, 0.8, 32)
        meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 5})
        
    # Grand Front Cantilevered Canopy / Porte-Cochere (35m x 18m x 3m)
    p, n, i = create_box(0, 8.5, 48, 38, 2.0, 16)
    meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 4})
    # Structural Canopy Columns
    for cx in [-16, 16]:
        p, n, i = create_cylinder(cx, 0, 54, 1.2, 1.2, 8.5, segments=16)
        meshes.append({'positions': p, 'normals': n, 'indices': i, 'material_idx': 4})
        
    build_glb(meshes, materials, output_path)

if __name__ == '__main__':
    models_dir = r"C:\Users\TLN RAO\.gemini\antigravity\scratch\cesium-xweather\models"
    os.makedirs(models_dir, exist_ok=True)
    
    generate_hospital_model(os.path.join(models_dir, "hospital_lod4.glb"))
    generate_chimney_model(os.path.join(models_dir, "chimney_lod4.glb"))
    generate_factory_complex_model(os.path.join(models_dir, "factory_complex_lod4.glb"))
    generate_school_model(os.path.join(models_dir, "school_lod4.glb"))
    generate_mall_model(os.path.join(models_dir, "mall_lod4.glb"))
    print("All 5 LOD3/LOD4 Architectural GLB Models Created Successfully!")
