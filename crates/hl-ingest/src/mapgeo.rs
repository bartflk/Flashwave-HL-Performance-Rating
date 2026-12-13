//! Maps read from the player's own TF2 files (Flashy, 13 Dec 2026): a
//! top-down picture of where players can stand, and the objectives, for
//! maps with no overview image and for exact control points everywhere.
//!
//! The `.bsp` is found in the TF2 folder (`tf/maps`, `tf/download/maps`,
//! `tf/custom/*/maps`) and read with vbsp, by Icewind (icewind1991), the
//! author of drops.tf. What it gives:
//!
//! - **The floor plan.** Every surface facing up that a player can stand on,
//!   drawn from above, higher floors lighter, walls and drops outlined. A
//!   surface with a player clip or solid just above it is a roof nobody
//!   stands on and is left out, so rooms show instead of their roofs. Only
//!   floor a player walks to from the spawn rooms is kept: a step goes
//!   through no wall or clip (the brushes themselves are tested), climbs no
//!   more than a jump and drops no more than a survivable fall; deep water
//!   and floor in or under a kill volume are out. That leaves out the 3D
//!   skybox, rooms nobody reaches and most scenery behind fences.
//! - **The objectives.** Each control point (`team_control_point`: index,
//!   name, place) with its capture zone (`trigger_capture_area`), the spawn
//!   rooms (`func_respawnroom`) and the payload track (`path_track`).
//!
//! Both are kept beside the overviews, under `generated/`, and made again
//! when the map file changes.

use anyhow::{Context, Result};
use base64::Engine;
use hl_core::maps::map_base;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet, VecDeque};
use std::path::{Path, PathBuf};
use vbsp::{Bsp, Vector};

/// Raised whenever the drawing changes: pictures made before are drawn again.
const DRAW_VERSION: u32 = 2;
/// The longest side of a picture, in pixels.
const MAX_PX: f64 = 2048.0;
/// Units per pixel at least: small maps are not blown up past this.
const MIN_UNITS_PER_PX: f64 = 3.0;
/// A step up between two floors that reads as a wall or a ledge.
const LEDGE: f32 = 40.0;

/// Whether a point is under water (or slime).
fn in_water(bsp: &Bsp, x: f32, y: f32, z: f32) -> bool {
    use vbsp::BrushFlags as F;
    let leaf = bsp.leaf_at(vec3(x, y, z));
    let first = usize::from(leaf.first_leaf_brush);
    let count = usize::from(leaf.leaf_brush_count);
    bsp.leaf_brushes.get(first..first + count).unwrap_or(&[]).iter().any(|lb| {
        let Some(brush) = bsp.brushes.get(usize::from(lb.brush)) else { return false };
        if !brush.flags.intersects(F::WATER | F::SLIME) {
            return false;
        }
        let a = brush.brush_side as usize;
        let n = brush.num_brush_sides as usize;
        n > 0
            && bsp.brush_sides.get(a..a + n).unwrap_or(&[]).iter().all(|side| {
                bsp.planes.get(usize::from(side.plane)).is_none_or(|pl| pl.normal.x * x + pl.normal.y * y + pl.normal.z * z - pl.dist <= 0.0)
            })
    })
}

/// Whether a player could be at a point: not inside a solid, player clip,
/// grate or glass brush. The leaf's own flags miss clips and detail walls,
/// so the brushes the leaf lists are tested one by one.
fn blocked(bsp: &Bsp, x: f32, y: f32, z: f32) -> bool {
    use vbsp::BrushFlags as F;
    let leaf = bsp.leaf_at(vec3(x, y, z));
    let first = usize::from(leaf.first_leaf_brush);
    let count = usize::from(leaf.leaf_brush_count);
    for lb in bsp.leaf_brushes.get(first..first + count).unwrap_or(&[]) {
        let Some(brush) = bsp.brushes.get(usize::from(lb.brush)) else { continue };
        if !brush.flags.intersects(F::SOLID | F::PLAYERCLIP | F::GRATE | F::WINDOW) {
            continue;
        }
        let a = brush.brush_side as usize;
        let n = brush.num_brush_sides as usize;
        let inside = bsp.brush_sides.get(a..a + n).unwrap_or(&[]).iter().all(|side| {
            bsp.planes.get(usize::from(side.plane)).is_none_or(|pl| pl.normal.x * x + pl.normal.y * y + pl.normal.z * z - pl.dist <= 0.0)
        });
        if inside && n > 0 {
            return true;
        }
    }
    false
}

/// What a map's file holds that the app draws.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MapGeo {
    /// The file's name without `.bsp`: the map's exact version.
    pub map: String,
    /// The picture's place in game units: left edge, top edge, width.
    pub min_x: f64,
    pub max_y: f64,
    pub size: f64,
    /// Height over width.
    pub aspect: f64,
    pub points: Vec<GeoPoint>,
    pub spawns: Vec<GeoBox>,
    /// The payload track, in order, `[x, y]`.
    pub track: Vec<[f32; 2]>,
    /// The file it was made from: its size and modified time, to know when
    /// to make it again.
    pub file_bytes: u64,
    pub file_mtime: u64,
    #[serde(default)]
    pub draw_version: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GeoPoint {
    /// `point_index`: the same number the demo's capture events carry.
    pub index: u8,
    pub name: String,
    pub x: f32,
    pub y: f32,
    pub z: f32,
    /// The capture zone, `[min x, min y, max x, max y]`, when found.
    pub area: Option<[f32; 4]>,
    /// The team holding it when a round starts: 0 none, 2 RED, 3 BLU.
    pub default_owner: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GeoBox {
    /// 2 RED, 3 BLU, 0 either.
    pub team: u8,
    pub area: [f32; 4],
}

/// The map's file in the TF2 folder: the exact name first, else the newest
/// file of the same map (`koth_product_final` for `product`).
pub fn find(tf: &Path, map: &str) -> Option<PathBuf> {
    let mut dirs = vec![tf.join("maps"), tf.join("download").join("maps")];
    if let Ok(rd) = std::fs::read_dir(tf.join("custom")) {
        dirs.extend(rd.flatten().map(|e| e.path().join("maps")));
    }
    let exact = format!("{}.bsp", map.to_ascii_lowercase());
    for d in &dirs {
        let p = d.join(&exact);
        if p.is_file() {
            return Some(p);
        }
    }
    let want = map_base(map);
    let mut best: Option<(std::time::SystemTime, PathBuf)> = None;
    for d in &dirs {
        let Ok(rd) = std::fs::read_dir(d) else { continue };
        for e in rd.flatten() {
            let p = e.path();
            let Some(stem) = p.file_stem().and_then(|s| s.to_str()) else { continue };
            if p.extension().and_then(|x| x.to_str()) != Some("bsp") || map_base(stem) != want {
                continue;
            }
            let t = e.metadata().and_then(|m| m.modified()).unwrap_or(std::time::UNIX_EPOCH);
            if best.as_ref().is_none_or(|(bt, _)| t > *bt) {
                best = Some((t, p));
            }
        }
    }
    best.map(|(_, p)| p)
}

fn file_stamp(p: &Path) -> (u64, u64) {
    let m = std::fs::metadata(p).ok();
    let bytes = m.as_ref().map_or(0, |m| m.len());
    let mtime = m.and_then(|m| m.modified().ok()).and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_secs());
    (bytes, mtime)
}

fn safe_name(s: &str) -> String {
    s.chars().map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' }).collect()
}

/// The map's picture and objectives, from the cache when its file has not
/// changed, else read and drawn now (a second or two) and kept.
pub fn load(tf: &Path, cache: &Path, map: &str) -> Result<Option<(MapGeo, PathBuf)>> {
    let Some(file) = find(tf, map) else { return Ok(None) };
    let stem = file.file_stem().and_then(|s| s.to_str()).unwrap_or(map).to_string();
    let (bytes, mtime) = file_stamp(&file);
    let dir = cache.join("generated");
    let json = dir.join(format!("{}.json", safe_name(&stem)));
    let png = dir.join(format!("{}.png", safe_name(&stem)));
    if let Ok(text) = std::fs::read_to_string(&json) {
        if let Ok(geo) = serde_json::from_str::<MapGeo>(&text) {
            if geo.file_bytes == bytes && geo.file_mtime == mtime && geo.draw_version == DRAW_VERSION && png.is_file() {
                return Ok(Some((geo, png)));
            }
        }
    }
    let data = std::fs::read(&file).with_context(|| format!("reading {}", file.display()))?;
    let bsp = Bsp::read(&data).map_err(|e| anyhow::anyhow!("{e}")).with_context(|| format!("reading the map {}", file.display()))?;
    let (mut geo, image) = draw(&bsp)?;
    geo.map = stem;
    geo.file_bytes = bytes;
    geo.file_mtime = mtime;
    geo.draw_version = DRAW_VERSION;
    std::fs::create_dir_all(&dir)?;
    image.save(&png).with_context(|| format!("writing {}", png.display()))?;
    std::fs::write(&json, serde_json::to_string(&geo)?)?;
    Ok(Some((geo, png)))
}

/// The picture as a data URL.
pub fn data_url(png: &Path) -> Result<String> {
    let b = std::fs::read(png)?;
    Ok(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(b)))
}

fn vec3(x: f32, y: f32, z: f32) -> Vector {
    Vector { x, y, z }
}

fn parse_vec(s: &str) -> Option<[f32; 3]> {
    let mut it = s.split_whitespace().map(|v| v.parse::<f32>().ok());
    Some([it.next()??, it.next()??, it.next()??])
}

/// A brush entity's box from its model (`"*12"`), moved by its origin.
fn model_box(bsp: &Bsp, model: &str, origin: Option<[f32; 3]>) -> Option<[f32; 4]> {
    let n: usize = model.strip_prefix('*')?.parse().ok()?;
    let m = bsp.models.get(n)?;
    let o = origin.unwrap_or([0.0; 3]);
    Some([m.mins.x + o[0], m.mins.y + o[1], m.maxs.x + o[0], m.maxs.y + o[1]])
}

/// The objectives from the entity lump.
/// A box in the map, `[min x, min y, min z, max x, max y, max z]`.
type Box3 = [f32; 6];

fn model_box3(bsp: &Bsp, model: &str, origin: Option<[f32; 3]>) -> Option<Box3> {
    let n: usize = model.strip_prefix('*')?.parse().ok()?;
    let m = bsp.models.get(n)?;
    let o = origin.unwrap_or([0.0; 3]);
    Some([m.mins.x + o[0], m.mins.y + o[1], m.mins.z + o[2], m.maxs.x + o[0], m.maxs.y + o[1], m.maxs.z + o[2]])
}

/// The death pits: `trigger_hurt` volumes that kill (damage 100 or more).
fn death_pits(bsp: &Bsp) -> Vec<Box3> {
    bsp.entities
        .iter()
        .filter(|e| e.prop("classname") == Some("trigger_hurt"))
        .filter(|e| e.prop("damage").and_then(|d| d.parse::<f32>().ok()).unwrap_or(0.0) >= 100.0)
        .filter_map(|e| e.prop("model").and_then(|m| model_box3(bsp, m, e.prop("origin").and_then(parse_vec))))
        .collect()
}

fn objectives(bsp: &Bsp) -> (Vec<GeoPoint>, Vec<GeoBox>, Vec<[f32; 2]>, Vec<[f32; 3]>) {
    let mut points = Vec::new();
    let mut areas: Vec<(String, [f32; 4])> = Vec::new();
    let mut spawns = Vec::new();
    let mut spawn_points = Vec::new();
    let mut tracks: HashMap<String, ([f32; 3], Option<String>)> = HashMap::new();
    let mut first_track: Option<String> = None;
    for e in bsp.entities.iter() {
        let class = e.prop("classname").unwrap_or("");
        let origin = e.prop("origin").and_then(parse_vec);
        match class {
            "team_control_point" => {
                let Some(o) = origin else { continue };
                points.push(GeoPoint {
                    index: e.prop("point_index").and_then(|v| v.parse().ok()).unwrap_or(points.len() as u8),
                    name: e.prop("targetname").unwrap_or("").to_string(),
                    x: o[0],
                    y: o[1],
                    z: o[2],
                    area: None,
                    default_owner: e.prop("point_default_owner").and_then(|v| v.parse().ok()).unwrap_or(0),
                });
            }
            "trigger_capture_area" => {
                if let (Some(target), Some(b)) = (e.prop("area_cap_point"), e.prop("model").and_then(|m| model_box(bsp, m, origin))) {
                    areas.push((target.to_string(), b));
                }
            }
            "func_respawnroom" => {
                if let Some(b) = e.prop("model").and_then(|m| model_box(bsp, m, origin)) {
                    spawns.push(GeoBox { team: e.prop("TeamNum").and_then(|v| v.parse().ok()).unwrap_or(0), area: b });
                }
            }
            "info_player_teamspawn" => {
                if let Some(o) = origin {
                    spawn_points.push(o);
                }
            }
            "path_track" => {
                if let (Some(name), Some(o)) = (e.prop("targetname"), origin) {
                    tracks.insert(name.to_string(), (o, e.prop("target").map(str::to_string)));
                }
            }
            "team_train_watcher" if first_track.is_none() => {
                first_track = e.prop("start_node").map(str::to_string);
            }
            _ => {}
        }
    }
    for p in &mut points {
        p.area = areas.iter().find(|(t, _)| *t == p.name).map(|(_, b)| *b);
    }
    points.sort_by_key(|p| p.index);
    // The track: from the watcher's start node along each `target`.
    let mut track = Vec::new();
    let mut seen = HashSet::new();
    let mut at = first_track;
    while let Some(name) = at {
        if !seen.insert(name.clone()) || track.len() > 2000 {
            break;
        }
        let Some((o, next)) = tracks.get(&name) else { break };
        track.push([o[0], o[1]]);
        at = next.clone();
    }
    (points, spawns, track, spawn_points)
}

/// A triangle of floor: its three corners and whether a player can stand on it.
struct Tri {
    p: [[f32; 3]; 3],
    z: f32,
}

/// Whether a player could stand on a triangle: open space above its middle
/// or above any corner pulled a third of the way in (a triangle against a
/// wall has its middle by the wall).
fn standable(bsp: &Bsp, p: &[[f32; 3]; 3], c: [f32; 3]) -> bool {
    let open = |x: f32, y: f32, z: f32| !blocked(bsp, x, y, z + 24.0);
    open(c[0], c[1], c[2]) || p.iter().any(|v| open(v[0] + (c[0] - v[0]) / 3.0, v[1] + (c[1] - v[1]) / 3.0, v[2] + (c[2] - v[2]) / 3.0))
}

/// Read the floors and draw them.
fn draw(bsp: &Bsp) -> Result<(MapGeo, image::GrayAlphaImage)> {
    let (points, spawns, track, spawn_points) = objectives(bsp);
    let world = bsp.models().next().context("the map has no world")?;
    let pits = death_pits(bsp);
    let mut tris: Vec<Tri> = Vec::new();
    for face in world.faces() {
        if !face.is_visible() {
            continue;
        }
        let flat = face.displacement().is_none();
        if flat && face.normal().z < 0.6 {
            continue;
        }
        let pos: Vec<Vector> = face.vertex_positions().collect();
        for t in pos.as_chunks::<3>().0 {
            let p = [[t[0].x, t[0].y, t[0].z], [t[1].x, t[1].y, t[1].z], [t[2].x, t[2].y, t[2].z]];
            if !flat {
                // A displacement's own triangles: floor where they face up.
                let (ux, uy, uz) = (p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]);
                let (vx, vy, vz) = (p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]);
                let (nx, ny, nz) = (uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
                let len = (nx * nx + ny * ny + nz * nz).sqrt();
                if len < 1e-3 || nz.abs() / len < 0.6 {
                    continue;
                }
            }
            let c = [(p[0][0] + p[1][0] + p[2][0]) / 3.0, (p[0][1] + p[1][1] + p[2][1]) / 3.0, (p[0][2] + p[1][2] + p[2][2]) / 3.0];
            if !standable(bsp, &p, c) {
                continue;
            }
            // Deep water: Product's canyon, a river bed.
            if in_water(bsp, c[0], c[1], c[2] + 48.0) {
                continue;
            }
            // In a kill volume, or under one: falling there is dying.
            if pits.iter().any(|b| c[0] >= b[0] && c[0] <= b[3] && c[1] >= b[1] && c[1] <= b[4] && c[2] <= b[5] && c[2] >= b[2] - 1024.0) {
                continue;
            }
            tris.push(Tri { p, z: c[2] });
        }
    }
    anyhow::ensure!(!tris.is_empty(), "the map has no floor to draw");

    // Keep the floor a player can walk to from the spawn rooms (and the
    // points): a step from one spot of floor to the next goes through no
    // wall or player clip and climbs no higher than a jump. Terrain behind a
    // fence, the 3D skybox and rooms nobody can reach are never reached.
    let rooms: Vec<[f32; 4]> = spawns.iter().map(|b| b.area).collect();
    let in_room = |p: &[f32; 3]| rooms.iter().any(|r| p[0] >= r[0] && p[0] <= r[2] && p[1] >= r[1] && p[1] <= r[3]);
    let mut starts: Vec<[f32; 3]> = spawn_points.iter().filter(|p| rooms.is_empty() || in_room(p)).copied().collect();
    if starts.is_empty() {
        starts = spawn_points.clone();
    }
    starts.extend(points.iter().map(|p| [p.x, p.y, p.z]));
    let reached = walkable(bsp, &tris, &starts);
    if !reached.is_empty() {
        tris = tris.into_iter().enumerate().filter(|(i, _)| reached.contains(i)).map(|(_, t)| t).collect();
    }
    anyhow::ensure!(!tris.is_empty(), "no floor reached from the spawns");

    // The picture's frame: the kept floor with a margin.
    let (mut x0, mut x1, mut y0, mut y1) = (f32::MAX, f32::MIN, f32::MAX, f32::MIN);
    for t in &tris {
        for v in &t.p {
            x0 = x0.min(v[0]);
            x1 = x1.max(v[0]);
            y0 = y0.min(v[1]);
            y1 = y1.max(v[1]);
        }
    }
    let margin = 128.0;
    let (x0, x1, y0, y1) = (f64::from(x0) - margin, f64::from(x1) + margin, f64::from(y0) - margin, f64::from(y1) + margin);
    let upp = ((x1 - x0).max(y1 - y0) / MAX_PX).max(MIN_UNITS_PER_PX);
    let w = ((x1 - x0) / upp).ceil() as u32;
    let h = ((y1 - y0) / upp).ceil() as u32;

    // Highest floor wins each pixel.
    let mut zbuf = vec![f32::MIN; (w * h) as usize];
    tris.sort_by(|a, b| a.z.total_cmp(&b.z));
    for t in &tris {
        let pts: Vec<(f64, f64)> = t.p.iter().map(|v| ((f64::from(v[0]) - x0) / upp, (y1 - f64::from(v[1])) / upp)).collect();
        let zs = [t.p[0][2], t.p[1][2], t.p[2][2]];
        fill_triangle(&pts, w, h, |i, l| {
            let z = l[0] * zs[0] + l[1] * zs[1] + l[2] * zs[2];
            zbuf[i] = zbuf[i].max(z);
        });
    }

    // Close the hair-thin gaps between triangles: an empty pixel with floor
    // on three or four sides takes the highest of them.
    let snapshot = zbuf.clone();
    for y in 1..h.saturating_sub(1) {
        for x in 1..w.saturating_sub(1) {
            let i = (y * w + x) as usize;
            if snapshot[i] != f32::MIN {
                continue;
            }
            let n = [snapshot[i - 1], snapshot[i + 1], snapshot[i - w as usize], snapshot[i + w as usize]];
            let filled: Vec<f32> = n.iter().copied().filter(|z| *z != f32::MIN).collect();
            if filled.len() >= 3 {
                zbuf[i] = filled.iter().copied().fold(f32::MIN, f32::max);
            }
        }
    }

    // Shade: higher is lighter; walls and drops dark.
    let mut heights: Vec<f32> = zbuf.iter().copied().filter(|z| *z > f32::MIN).collect();
    heights.sort_by(|a, b| a.total_cmp(b));
    let lo = heights.get(heights.len() / 20).copied().unwrap_or(0.0);
    let hi = heights.get(heights.len() * 19 / 20).copied().unwrap_or(lo + 1.0).max(lo + 1.0);
    let mut img = image::GrayAlphaImage::new(w, h);
    for y in 0..h {
        for x in 0..w {
            let i = (y * w + x) as usize;
            let z = zbuf[i];
            if z == f32::MIN {
                continue;
            }
            let k = ((z - lo) / (hi - lo)).clamp(0.0, 1.0);
            // Dark, as the app is: low floors near the ground colour, high ones
            // a little lighter, edges lighter still.
            let mut v = 46.0 + k * 66.0;
            // An edge: an empty or much lower neighbour.
            let mut edge = false;
            for (dx, dy) in [(-1i32, 0i32), (1, 0), (0, -1), (0, 1)] {
                let (nx, ny) = (x as i32 + dx, y as i32 + dy);
                if nx < 0 || ny < 0 || nx >= w as i32 || ny >= h as i32 {
                    edge = true;
                    break;
                }
                let nz = zbuf[(ny as u32 * w + nx as u32) as usize];
                if nz == f32::MIN || z - nz > LEDGE {
                    edge = true;
                    break;
                }
            }
            if edge {
                v = (v + 46.0).min(150.0);
            }
            img.put_pixel(x, y, image::LumaA([v as u8, 255]));
        }
    }
    let geo = MapGeo {
        map: String::new(),
        min_x: x0,
        max_y: y1,
        size: f64::from(w) * upp,
        aspect: f64::from(h) / f64::from(w),
        points,
        spawns,
        track,
        file_bytes: 0,
        file_mtime: 0,
        draw_version: DRAW_VERSION,
    };
    Ok((geo, img))
}

/// The grid floor is sampled on for walking, in units.
const WALK_CELL: f32 = 48.0;
/// The highest step up a walk takes: a jump.
const JUMP: f32 = 72.0;
/// The deepest drop a walk takes: below this a fall is a death, as into
/// Product's canyon, which has no kill trigger.
const MAX_DROP: f32 = 700.0;

/// Which triangles a player reaches walking from `starts`.
fn walkable(bsp: &Bsp, tris: &[Tri], starts: &[[f32; 3]]) -> HashSet<usize> {
    // Spots of floor: each triangle sampled on a grid (its middle at least),
    // keyed by cell, each with its height and triangle.
    let mut spots: HashMap<(i32, i32), Vec<(f32, usize)>> = HashMap::new();
    let key = |x: f32, y: f32| ((x / WALK_CELL).floor() as i32, (y / WALK_CELL).floor() as i32);
    for (i, t) in tris.iter().enumerate() {
        let [a, b, c] = t.p;
        let (x0, x1) = (a[0].min(b[0]).min(c[0]), a[0].max(b[0]).max(c[0]));
        let (y0, y1) = (a[1].min(b[1]).min(c[1]), a[1].max(b[1]).max(c[1]));
        let det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
        let mut push = |x: f32, y: f32| {
            if det.abs() < 1e-6 {
                return;
            }
            let l1 = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / det;
            let l2 = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / det;
            let l3 = 1.0 - l1 - l2;
            if l1 < -0.01 || l2 < -0.01 || l3 < -0.01 {
                return;
            }
            let z = l1 * a[2] + l2 * b[2] + l3 * c[2];
            let list = spots.entry(key(x, y)).or_default();
            if !list.iter().any(|(oz, oi)| (oz - z).abs() < 24.0 && *oi == i) {
                list.push((z, i));
            }
        };
        push((a[0] + b[0] + c[0]) / 3.0, (a[1] + b[1] + c[1]) / 3.0);
        let mut y = (y0 / WALK_CELL).floor() * WALK_CELL + WALK_CELL / 2.0;
        while y <= y1 {
            let mut x = (x0 / WALK_CELL).floor() * WALK_CELL + WALK_CELL / 2.0;
            while x <= x1 {
                push(x, y);
                x += WALK_CELL;
            }
            y += WALK_CELL;
        }
    }
    let open = |x: f32, y: f32, z: f32| !blocked(bsp, x, y, z);
    let centre = |c: (i32, i32)| ((c.0 as f32 + 0.5) * WALK_CELL, (c.1 as f32 + 0.5) * WALK_CELL);
    // A node: a cell and one height in it.
    let mut seen: HashSet<((i32, i32), i32)> = HashSet::new();
    let mut reached: HashSet<usize> = HashSet::new();
    let mut queue: VecDeque<((i32, i32), f32)> = VecDeque::new();
    for s in starts {
        let c = key(s[0], s[1]);
        // The floor under a start: the highest spot at or below its feet.
        for dx in -1..=1 {
            for dy in -1..=1 {
                let cc = (c.0 + dx, c.1 + dy);
                if let Some(list) = spots.get(&cc) {
                    if let Some(&(z, _)) = list.iter().filter(|(z, _)| *z <= s[2] + 32.0).max_by(|a, b| a.0.total_cmp(&b.0)) {
                        if seen.insert((cc, (z / 24.0).round() as i32)) {
                            queue.push_back((cc, z));
                        }
                    }
                }
            }
        }
    }
    while let Some((c, z)) = queue.pop_front() {
        if let Some(list) = spots.get(&c) {
            for (sz, i) in list {
                if (sz - z).abs() < 24.0 {
                    reached.insert(*i);
                }
            }
        }
        let (cx, cy) = centre(c);
        for dx in -1..=1i32 {
            for dy in -1..=1i32 {
                if dx == 0 && dy == 0 {
                    continue;
                }
                let n = (c.0 + dx, c.1 + dy);
                let Some(list) = spots.get(&n) else { continue };
                let (nx, ny) = centre(n);
                for &(nz, _) in list {
                    if nz - z > JUMP || z - nz > MAX_DROP {
                        continue;
                    }
                    let node = (n, (nz / 24.0).round() as i32);
                    if seen.contains(&node) {
                        continue;
                    }
                    // Through the gap at chest height: no wall, no clip.
                    let top = z.max(nz) + 36.0;
                    if !open((cx + nx) / 2.0, (cy + ny) / 2.0, top) || !open(nx, ny, nz + 36.0) {
                        continue;
                    }
                    seen.insert(node);
                    queue.push_back((n, nz));
                }
            }
        }
    }
    reached
}

/// Every pixel inside a triangle (pixel centres), in a `w`×`h` picture.
fn fill_triangle(p: &[(f64, f64)], w: u32, h: u32, mut put: impl FnMut(usize, [f32; 3])) {
    let (a, b, c) = (p[0], p[1], p[2]);
    let minx = a.0.min(b.0).min(c.0).floor().max(0.0) as i64;
    let maxx = a.0.max(b.0).max(c.0).ceil().min(f64::from(w) - 1.0) as i64;
    let miny = a.1.min(b.1).min(c.1).floor().max(0.0) as i64;
    let maxy = a.1.max(b.1).max(c.1).ceil().min(f64::from(h) - 1.0) as i64;
    let edge = |p: (f64, f64), q: (f64, f64), r: (f64, f64)| (q.0 - p.0) * (r.1 - p.1) - (q.1 - p.1) * (r.0 - p.0);
    let area = edge(a, b, c);
    if area.abs() < 1e-9 {
        return;
    }
    for y in miny..=maxy {
        for x in minx..=maxx {
            let pt = (x as f64 + 0.5, y as f64 + 0.5);
            let (w0, w1, w2) = (edge(b, c, pt), edge(c, a, pt), edge(a, b, pt));
            let inside = if area > 0.0 { w0 >= 0.0 && w1 >= 0.0 && w2 >= 0.0 } else { w0 <= 0.0 && w1 <= 0.0 && w2 <= 0.0 };
            if inside {
                let l = [(w0 / area) as f32, (w1 / area) as f32, (w2 / area) as f32];
                put((y as u64 * u64::from(w) + x as u64) as usize, l);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_triangle_fills_the_pixels_inside_it() {
        let mut n = 0;
        fill_triangle(&[(0.0, 0.0), (10.0, 0.0), (0.0, 10.0)], 20, 20, |_, l| {
            assert!(((l[0] + l[1] + l[2]) - 1.0).abs() < 1e-4);
            n += 1;
        });
        assert!((40..=65).contains(&n), "about half of a 10x10 square: {n}");
        let mut m = 0;
        fill_triangle(&[(0.0, 10.0), (10.0, 0.0), (0.0, 0.0)], 20, 20, |_, _| m += 1);
        assert_eq!(n, m, "either winding fills the same");
    }

    #[test]
    fn a_vector_in_an_entity_reads() {
        assert_eq!(parse_vec("1 -2.5 3"), Some([1.0, -2.5, 3.0]));
        assert_eq!(parse_vec("1 2"), None);
    }

    /// Draws real maps from a TF2 folder: `HL_TF_DIR=<tf> HL_OUT=<dir>
    /// cargo test -p hl-ingest mapgeo -- --ignored`.
    #[test]
    #[ignore]
    fn real_maps_draw() {
        let (Ok(tf), Ok(out)) = (std::env::var("HL_TF_DIR"), std::env::var("HL_OUT")) else { return };
        for map in std::env::var("HL_MAPS").unwrap_or_else(|_| "koth_product,cp_steel,koth_slasher".into()).split(',') {
            let t0 = std::time::Instant::now();
            if let Some(f) = find(Path::new(&tf), map) {
                let data = std::fs::read(&f).unwrap();
                let bsp = Bsp::read(&data).unwrap();
                println!("  pits {:?}", death_pits(&bsp).iter().map(|b| b.map(|v| v as i32)).collect::<Vec<_>>());

            }
            let got = load(Path::new(&tf), Path::new(&out), map).unwrap();
            let (geo, png) = got.expect("map found");
            println!("{map}: {} in {:?}, {} points {:?}, {} spawns, track {}, size {:.0}, aspect {:.2}, {}", geo.map, t0.elapsed(), geo.points.len(), geo.points.iter().map(|p| (p.index, p.area.is_some())).collect::<Vec<_>>(), geo.spawns.len(), geo.track.len(), geo.size, geo.aspect, png.display());
        }
    }

    #[test]
    fn a_map_name_is_kept_to_safe_characters() {
        assert_eq!(safe_name("koth_product_final"), "koth_product_final");
        assert_eq!(safe_name("../x y"), "___x_y");
    }
}
