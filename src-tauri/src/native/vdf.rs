//! Parser do formato KeyValues/VDF da Valve (libraryfolders.vdf, *.acf, loginusers.vdf, *.vcfg, cs2_video.txt).

use std::collections::BTreeMap;

#[derive(Debug, Clone, PartialEq)]
pub enum Vdf {
    Str(String),
    Obj(Vec<(String, Vdf)>),
}

impl Vdf {
    /// Busca uma chave (sem diferenciar maiúsculas) num objeto.
    pub fn get(&self, key: &str) -> Option<&Vdf> {
        match self {
            Vdf::Obj(items) => items.iter().find(|(k, _)| k.eq_ignore_ascii_case(key)).map(|(_, v)| v),
            Vdf::Str(_) => None,
        }
    }

    pub fn str(&self, key: &str) -> Option<&str> {
        match self.get(key)? {
            Vdf::Str(s) => Some(s),
            Vdf::Obj(_) => None,
        }
    }

    pub fn entries(&self) -> &[(String, Vdf)] {
        match self {
            Vdf::Obj(items) => items,
            Vdf::Str(_) => &[],
        }
    }

    /// Todas as folhas `chave → valor`, achatadas (a última ocorrência vence).
    pub fn leaves(&self) -> BTreeMap<String, String> {
        fn walk(v: &Vdf, out: &mut BTreeMap<String, String>) {
            for (k, child) in v.entries() {
                match child {
                    Vdf::Str(s) => {
                        out.insert(k.to_ascii_lowercase(), s.clone());
                    }
                    Vdf::Obj(_) => walk(child, out),
                }
            }
        }
        let mut out = BTreeMap::new();
        walk(self, &mut out);
        out
    }
}

/// Converte o texto num objeto raiz. Tolerante: comentários `//`, chaves sem aspas e condicionais `[$WIN32]`.
pub fn parse(text: &str) -> Result<Vdf, String> {
    let tokens = tokenize(text)?;
    let mut pos = 0;
    let items = parse_items(&tokens, &mut pos, true)?;
    Ok(Vdf::Obj(items))
}

#[derive(Debug, PartialEq)]
enum Tok {
    Str(String),
    Open,
    Close,
}

fn tokenize(text: &str) -> Result<Vec<Tok>, String> {
    let mut out = Vec::new();
    let mut chars = text.chars().peekable();
    while let Some(&c) = chars.peek() {
        match c {
            c if c.is_whitespace() => {
                chars.next();
            }
            '{' => {
                chars.next();
                out.push(Tok::Open);
            }
            '}' => {
                chars.next();
                out.push(Tok::Close);
            }
            '/' => {
                chars.next();
                if chars.peek() == Some(&'/') {
                    for ch in chars.by_ref() {
                        if ch == '\n' {
                            break;
                        }
                    }
                } else {
                    return Err("barra inesperada".into());
                }
            }
            '[' => {
                // condicional de plataforma, ex. [$WIN32]: ignorado
                for ch in chars.by_ref() {
                    if ch == ']' {
                        break;
                    }
                }
            }
            '"' => {
                chars.next();
                let mut s = String::new();
                loop {
                    match chars.next() {
                        None => return Err("aspas não fechadas".into()),
                        Some('"') => break,
                        Some('\\') => match chars.next() {
                            Some('n') => s.push('\n'),
                            Some('t') => s.push('\t'),
                            Some(other) => s.push(other),
                            None => return Err("escape no fim do arquivo".into()),
                        },
                        Some(ch) => s.push(ch),
                    }
                }
                out.push(Tok::Str(s));
            }
            _ => {
                let mut s = String::new();
                while let Some(&ch) = chars.peek() {
                    if ch.is_whitespace() || ch == '{' || ch == '}' || ch == '"' {
                        break;
                    }
                    s.push(ch);
                    chars.next();
                }
                out.push(Tok::Str(s));
            }
        }
    }
    Ok(out)
}

fn parse_items(t: &[Tok], pos: &mut usize, root: bool) -> Result<Vec<(String, Vdf)>, String> {
    let mut items = Vec::new();
    loop {
        match t.get(*pos) {
            None if root => return Ok(items),
            None => return Err("objeto não fechado".into()),
            Some(Tok::Close) if !root => {
                *pos += 1;
                return Ok(items);
            }
            Some(Tok::Close) => return Err("chave de fechamento sobrando".into()),
            Some(Tok::Open) => return Err("objeto sem nome".into()),
            Some(Tok::Str(key)) => {
                *pos += 1;
                match t.get(*pos) {
                    Some(Tok::Str(v)) => {
                        *pos += 1;
                        items.push((key.clone(), Vdf::Str(v.clone())));
                    }
                    Some(Tok::Open) => {
                        *pos += 1;
                        let child = parse_items(t, pos, false)?;
                        items.push((key.clone(), Vdf::Obj(child)));
                    }
                    _ => return Err(format!("valor ausente para \"{key}\"")),
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_library_folders() {
        let text = r#"
"libraryfolders"
{
	"0"
	{
		"path"		"C:\\Program Files (x86)\\Steam"
		"apps" { "730" "71749032983" }
	}
	// comentário
	"1" { "path" "D:\\SteamLibrary" }
}"#;
        let v = parse(text).unwrap();
        let lf = v.get("libraryfolders").unwrap();
        assert_eq!(lf.get("0").unwrap().str("path"), Some(r"C:\Program Files (x86)\Steam"));
        assert_eq!(lf.get("1").unwrap().str("PATH"), Some(r"D:\SteamLibrary"));
        assert!(lf.get("0").unwrap().get("apps").unwrap().get("730").is_some());
    }

    #[test]
    fn flattens_convars() {
        let v = parse("\"config\" { \"convars\" { \"sensitivity\" \"1.05\" \"cl_crosshairstyle\" \"4\" } }").unwrap();
        let l = v.leaves();
        assert_eq!(l.get("sensitivity").map(String::as_str), Some("1.05"));
        assert_eq!(l.get("cl_crosshairstyle").map(String::as_str), Some("4"));
    }

    #[test]
    fn rejects_broken_input() {
        assert!(parse("\"a\" { \"b\" \"c\"").is_err());
        assert!(parse("\"a\" \"unterminated").is_err());
    }
}
