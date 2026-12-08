//! Registro dos adaptadores de fontes externas.

pub mod app_content;
pub mod community_feed;
pub mod faceit;
pub mod github;
pub mod steam;
pub mod valve_vrs;

use super::SourceAdapter;

pub fn get(id: &str) -> Option<Box<dyn SourceAdapter>> {
    match id {
        "app_content" => Some(Box::new(app_content::AppContent)),
        "valve_vrs" => Some(Box::new(valve_vrs::ValveVrs)),
        "community_feed" => Some(Box::new(community_feed::CommunityFeed)),
        "github" => Some(Box::new(github::GithubCommunity)),
        "steam" => Some(Box::new(steam::SteamProfile)),
        "faceit" => Some(Box::new(faceit::Faceit)),
        _ => None, // gsi e demo são locais; prosettings e hltv não têm acesso autorizado
    }
}
