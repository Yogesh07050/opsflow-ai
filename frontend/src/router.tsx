import { createBrowserRouter, type RouteObject } from "react-router";

import {
  ProtectedRoute,
  PublicOnlyRoute,
  RequireOrganization,
  RequirePermission,
} from "@/components/auth/protected-route";
import { AppLayout } from "@/layouts/app-layout";
import { AuthLayout } from "@/layouts/auth-layout";
import { ActivityPage } from "@/pages/activity/activity-page";
import { AnalyticsPage } from "@/pages/analytics/analytics-page";
import { ApprovalDetailPage } from "@/pages/approvals/approval-detail-page";
import { ApprovalsPage } from "@/pages/approvals/approvals-page";
import { LoginPage } from "@/pages/auth/login-page";
import { RegisterPage } from "@/pages/auth/register-page";
import { DashboardPage } from "@/pages/dashboard/dashboard-page";
import { DocumentsPage } from "@/pages/documents/documents-page";
import { AcceptInvitationPage } from "@/pages/invitations/accept-invitation-page";
import { NotFoundPage } from "@/pages/not-found-page";
import { NotificationsPage } from "@/pages/notifications/notifications-page";
import { OnboardingPage } from "@/pages/onboarding/onboarding-page";
import { ExpensesPage } from "@/pages/registers/expenses-page";
import { PurchasesPage } from "@/pages/registers/purchases-page";
import { VendorsPage } from "@/pages/registers/vendors-page";
import { EditRequestPage } from "@/pages/requests/edit-request-page";
import { NewRequestPage } from "@/pages/requests/new-request-page";
import { RequestDetailPage } from "@/pages/requests/request-detail-page";
import { RequestsPage } from "@/pages/requests/requests-page";
import { IntegrationsPage } from "@/pages/settings/integrations-page";
import { MembersPage } from "@/pages/settings/members-page";
import { OrganizationSettingsPage } from "@/pages/settings/organization-settings-page";
import { PoliciesPage } from "@/pages/settings/policies-page";
import { ExecutionDetailPage } from "@/pages/workflows/execution-detail-page";
import { ExecutionsPage } from "@/pages/workflows/executions-page";
import { WorkflowsPage } from "@/pages/workflows/workflows-page";

export const routes: RouteObject[] = [
  {
    element: <PublicOnlyRoute />,
    children: [
      {
        element: <AuthLayout />,
        children: [
          { path: "/login", element: <LoginPage /> },
          { path: "/register", element: <RegisterPage /> },
        ],
      },
    ],
  },
  {
    // Public with session-aware behaviour (sign in / register / accept).
    element: <AuthLayout />,
    children: [{ path: "/invitations/:token", element: <AcceptInvitationPage /> }],
  },
  {
    element: <ProtectedRoute />,
    children: [
      {
        element: <AuthLayout />,
        children: [{ path: "/onboarding", element: <OnboardingPage /> }],
      },
      {
        element: <RequireOrganization />,
        children: [
          {
            element: <AppLayout />,
            children: [
              { path: "/", element: <DashboardPage /> },

              // Operations
              { path: "/requests", element: <RequestsPage /> },
              { path: "/requests/new", element: <NewRequestPage /> },
              { path: "/requests/:id", element: <RequestDetailPage /> },
              { path: "/requests/:id/edit", element: <EditRequestPage /> },
              { path: "/documents", element: <DocumentsPage /> },

              // Approvals and workflows
              { path: "/approvals", element: <ApprovalsPage /> },
              { path: "/approvals/:id", element: <ApprovalDetailPage /> },
              {
                path: "/workflows",
                element: (
                  <RequirePermission permission="workflows:view">
                    <WorkflowsPage />
                  </RequirePermission>
                ),
              },
              { path: "/workflows/executions", element: <ExecutionsPage /> },
              { path: "/workflows/executions/:id", element: <ExecutionDetailPage /> },

              // Registers
              { path: "/purchases", element: <PurchasesPage /> },
              { path: "/expenses", element: <ExpensesPage /> },
              { path: "/vendors", element: <VendorsPage /> },

              // Insight
              { path: "/analytics", element: <AnalyticsPage /> },
              { path: "/notifications", element: <NotificationsPage /> },
              { path: "/activity", element: <ActivityPage /> },

              // Organisation
              { path: "/settings/organization", element: <OrganizationSettingsPage /> },
              { path: "/settings/members", element: <MembersPage /> },
              {
                path: "/settings/policies",
                element: <PoliciesPage />,
              },
              {
                path: "/settings/integrations",
                element: (
                  <RequirePermission permission="integrations:manage">
                    <IntegrationsPage />
                  </RequirePermission>
                ),
              },
            ],
          },
        ],
      },
    ],
  },
  { path: "*", element: <NotFoundPage /> },
];

export const router = createBrowserRouter(routes);
