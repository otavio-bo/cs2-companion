//! Servidor local da Game State Integration (mecanismo oficial da Valve).
//! O CS2 envia o estado da partida para 127.0.0.1; ao fim do mapa, a partida vira um registro em `matches`.

use std::io::Read;
use std::sync::{Arc, Mutex};
use std::thread;

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter};

use crate::db::Database;
use crate::util::{now_iso, sha256_hex};

#[derive(Debug, Default, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveState {
    pub connected: bool,
    pub last_update: Option<String>,
    pub map: Option<String>,
    pub mode: Option<String>,
    pub phase: Option<String>,
    pub round: Option<i64>,
    pub score_ct: i64,
    pub score_t: i64,
    pub team: Option<String>,
    pub kills: i64,
    pub deaths: i64,
    pub assists: i64,
    pub mvps: i64,
    pub damage: i64,
    pub headshot_kills: i64,
    pub last_saved_match_id: Option<i64>,
}

/// Acumulador da partida em andamento.
#[derive(Default)]
struct Tracker {
    state: LiveState,
    steam_id: Option<String>,
    started_at: Option<String>,
    cur_round: i64,
    round_dmg: i64,
    round_hs: i64,
    total_dmg: i64,
    total_hs: i64,
    saved: bool,
}

impl Tracker {
    fn reset(&mut self, map: &str, mode: &str) {
        let keep = self.state.last_saved_match_id;
        *self = Tracker::default();
        self.state.map = Some(map.into());
        self.state.mode = Some(mode.into());
        self.state.last_saved_match_id = keep;
        self.started_at = Some(now_iso());
    }

    fn close_round(&mut self) {
        self.total_dmg += self.round_dmg;
        self.total_hs += self.round_hs;
        self.round_dmg = 0;
        self.round_hs = 0;
    }
}

pub type Shared = Arc<Mutex<LiveState>>;

pub fn start(app: AppHandle, db: Database, port: u16, token: String) -> Shared {
    let live: Shared = Arc::new(Mutex::new(LiveState::default()));
    let out = live.clone();
    thread::Builder::new()
        .name("gsi".into())
        .spawn(move || {
            let server = match tiny_http::Server::http(("127.0.0.1", port)) {
                Ok(s) => s,
                Err(e) => {
                    eprintln!("GSI: não foi possível abrir a porta {port}: {e}");
                    return;
                }
            };
            let mut tracker = Tracker::default();
            for mut req in server.incoming_requests() {
                let mut body = String::new();
                let ok = req.url() == "/gsi" && req.as_reader().take(1 << 20).read_to_string(&mut body).is_ok();
                let _ = req.respond(tiny_http::Response::empty(if ok { 200 } else { 400 }));
                if !ok {
                    continue;
                }
                let Ok(v) = serde_json::from_str::<Value>(&body) else { continue };
                if v["auth"]["token"].as_str() != Some(token.as_str()) {
                    continue; // não veio do nosso arquivo de configuração
                }
                if let Some(saved) = process(&mut tracker, &v, &db) {
                    tracker.state.last_saved_match_id = Some(saved);
                    let _ = app.emit("gsi://match-saved", saved);
                    // O CS2 não grava a demo sozinho: lembra de baixá-la para a análise completa.
                    if crate::db::settings::get_bool(&db, "cs2.demo_auto_import", true) {
                        let _ = db.with(|c| {
                            c.execute(
                                "INSERT INTO notifications (level, category, title, body, link) VALUES ('info', 'matches',
                                   'Partida registrada', 'Para a análise completa, baixe a demo no CS2 (Assistir → Suas partidas). O app importa sozinho quando ela chegar.', '/analytics')",
                                [],
                            )?;
                            Ok(())
                        });
                    }
                }
                tracker.state.connected = true;
                tracker.state.last_update = Some(now_iso());
                if let Ok(mut l) = live.lock() {
                    *l = tracker.state.clone();
                }
                let _ = app.emit("gsi://state", &tracker.state);
            }
        })
        .expect("thread do GSI");
    out
}

/// Atualiza o acumulador. Devolve o id da partida quando ela termina e é salva.
fn process(t: &mut Tracker, v: &Value, db: &Database) -> Option<i64> {
    let map = &v["map"];
    let Some(map_name) = map["name"].as_str() else {
        t.state.phase = Some("menu".into());
        return None;
    };
    let mode = map["mode"].as_str().unwrap_or("unknown");
    let phase = map["phase"].as_str().unwrap_or("");
    if t.state.map.as_deref() != Some(map_name) || (t.saved && phase != "gameover") {
        t.reset(map_name, mode);
    }
    t.state.phase = Some(phase.into());
    t.state.score_ct = map["team_ct"]["score"].as_i64().unwrap_or(0);
    t.state.score_t = map["team_t"]["score"].as_i64().unwrap_or(0);
    let round = map["round"].as_i64().unwrap_or(0);
    t.state.round = Some(round);
    if phase == "warmup" {
        return None;
    }
    if round != t.cur_round {
        t.close_round();
        t.cur_round = round;
    }

    let provider = v["provider"]["steamid"].as_str();
    let player = &v["player"];
    // Só contabiliza quando o jogador observado é você (ao morrer, o GSI mostra quem você assiste).
    if provider.is_some() && player["steamid"].as_str() == provider {
        t.steam_id = provider.map(str::to_owned);
        t.state.team = player["team"].as_str().map(str::to_owned);
        let ms = &player["match_stats"];
        t.state.kills = ms["kills"].as_i64().unwrap_or(t.state.kills);
        t.state.deaths = ms["deaths"].as_i64().unwrap_or(t.state.deaths);
        t.state.assists = ms["assists"].as_i64().unwrap_or(t.state.assists);
        t.state.mvps = ms["mvps"].as_i64().unwrap_or(t.state.mvps);
        let st = &player["state"];
        t.round_dmg = t.round_dmg.max(st["round_totaldmg"].as_i64().unwrap_or(0));
        t.round_hs = t.round_hs.max(st["round_killhs"].as_i64().unwrap_or(0));
    }
    t.state.damage = t.total_dmg + t.round_dmg;
    t.state.headshot_kills = t.total_hs + t.round_hs;

    if phase == "gameover" && !t.saved {
        t.saved = true;
        t.close_round();
        return save(t, db).ok();
    }
    None
}

fn save(t: &Tracker, db: &Database) -> crate::error::AppResult<i64> {
    let s = &t.state;
    let rounds = s.score_ct + s.score_t;
    let (own, enemy) = match s.team.as_deref() {
        Some("CT") => (s.score_ct, s.score_t),
        Some("T") => (s.score_t, s.score_ct),
        _ => (s.score_ct, s.score_t),
    };
    let result = if s.team.is_none() { None } else if own > enemy { Some("win") } else if own < enemy { Some("loss") } else { Some("tie") };
    let started = t.started_at.clone().unwrap_or_else(now_iso);
    let source_ref = sha256_hex(format!("{}|{}|{}", t.steam_id.as_deref().unwrap_or("?"), s.map.as_deref().unwrap_or("?"), started).as_bytes());
    let raw = serde_json::to_string(s)?;
    let now = now_iso();
    db.with(|c| {
        c.execute(
            "INSERT INTO matches (source_id, source_ref, fetched_at, verified_at, reliability, map_name, game_mode, played_at,
               result, score_own, score_enemy, kills, deaths, assists, damage, rounds, headshot_kills, mvps, raw)
             VALUES ('gsi', ?1, ?2, ?2, 'verified', ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)
             ON CONFLICT(source_id, source_ref) DO NOTHING",
            rusqlite::params![
                source_ref, now, s.map, s.mode, started, result, own, enemy, s.kills, s.deaths, s.assists,
                s.damage, rounds, s.headshot_kills, s.mvps, raw
            ],
        )?;
        c.execute(
            "INSERT INTO activity_log (type, payload) VALUES ('match_recorded', json_object('map', ?1, 'result', ?2))",
            (s.map.as_deref(), result),
        )?;
        Ok(c.last_insert_rowid())
    })?;
    db.with(|c| Ok(c.query_row("SELECT id FROM matches WHERE source_id='gsi' AND source_ref=?1", [&source_ref], |r| r.get(0))?))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn payload(phase: &str, round: i64, ct: i64, tt: i64, me: bool, kills: i64, dmg: i64, hs: i64) -> Value {
        json!({
            "provider": {"steamid": "765"},
            "map": {"name": "de_mirage", "mode": "competitive", "phase": phase, "round": round,
                    "team_ct": {"score": ct}, "team_t": {"score": tt}},
            "player": {"steamid": if me {"765"} else {"999"}, "team": "CT",
                       "state": {"round_totaldmg": dmg, "round_killhs": hs},
                       "match_stats": {"kills": kills, "deaths": 1, "assists": 2, "mvps": 1}}
        })
    }

    #[test]
    fn records_a_match_with_adr_and_hs() {
        let db = Database::open_in_memory().unwrap();
        let mut t = Tracker::default();
        assert!(process(&mut t, &payload("warmup", 0, 0, 0, true, 0, 0, 0), &db).is_none());
        process(&mut t, &payload("live", 0, 0, 0, true, 1, 50, 0), &db);
        process(&mut t, &payload("live", 0, 0, 0, true, 2, 120, 1), &db);
        // morreu: o GSI mostra outro jogador; o dano da rodada fica preservado
        process(&mut t, &payload("live", 0, 0, 0, false, 9, 300, 3), &db);
        process(&mut t, &payload("live", 1, 1, 0, true, 3, 80, 1), &db);
        let id = process(&mut t, &payload("gameover", 1, 2, 0, true, 3, 100, 1), &db).expect("partida salva");
        let m = db.query_one_json("SELECT * FROM v_matches WHERE id = ?1", [id]).unwrap().unwrap();
        assert_eq!(m["result"], "win");
        assert_eq!(m["kills"], 3);
        assert_eq!(m["damage"], 220); // 120 + 100
        assert_eq!(m["headshotKills"], 2);
        assert_eq!(m["rounds"], 2);
        assert_eq!(m["adr"], 110.0);
        assert_eq!(m["effectiveReliability"], "verified");
        // gameover repetido não duplica
        assert!(process(&mut t, &payload("gameover", 1, 2, 0, true, 3, 100, 1), &db).is_none());
    }
}
