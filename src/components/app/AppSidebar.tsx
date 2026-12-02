import { Link, useRouterState } from "@tanstack/react-router";
import { AlertTriangle, BarChart3, CalendarDays, LayoutDashboard, ScrollText, Users } from "lucide-react";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel,
  SidebarHeader, SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem,
} from "@/components/ui/sidebar";
import { useAppState } from "@/state/AppStateProvider";

/** Main navigation. Pure presentation; the badge reads open exceptions from state. */
const ITEMS = [
  { title: "Yleiskatsaus", url: "/", icon: LayoutDashboard },
  { title: "Vuorosuunnittelu", url: "/vuorot", icon: CalendarDays },
  { title: "Poikkeamat", url: "/poikkeamat", icon: AlertTriangle },
  { title: "Työntekijät ja asiakkaat", url: "/henkilot", icon: Users },
  { title: "Kannattavuus", url: "/kannattavuus", icon: BarChart3 },
  { title: "Tapahtumaloki", url: "/loki", icon: ScrollText },
] as const;

export function AppSidebar() {
  const path = useRouterState({ select: (r) => r.location.pathname });
  const { state } = useAppState();
  const open = state.exceptions.filter((e) => e.status !== "resolved").length;
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <div className="px-2 py-1 group-data-[collapsible=icon]:hidden">
          <div className="text-sm font-semibold">Kotova SmartShift</div>
          <div className="text-xs text-muted-foreground">Toiminnanohjaus · demo</div>
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Toiminnot</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {ITEMS.map((item) => (
                <SidebarMenuItem key={item.url}>
                  <SidebarMenuButton asChild isActive={path === item.url} tooltip={item.title}>
                    <Link to={item.url}>
                      <item.icon />
                      <span>{item.title}</span>
                    </Link>
                  </SidebarMenuButton>
                  {item.url === "/poikkeamat" && open > 0 && <SidebarMenuBadge>{open}</SidebarMenuBadge>}
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <div className="px-2 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">Kuvitteellinen demoaineisto</div>
      </SidebarFooter>
    </Sidebar>
  );
}
