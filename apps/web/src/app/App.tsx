import { lazy, Suspense, useState } from "react";
import { purgeSuspendedAccount } from "../features/drafts/local-vault.js";
import { LaboratoryClinicOrderPanel } from "../features/orders/LaboratoryClinicOrderPanel.js";
import { AuditLogPanel } from "../features/audit/AuditLogPanel.js";
import { EmailQueuePanel } from "../features/notifications/EmailQueuePanel.js";
import { InternalNoticePanel } from "../features/notifications/InternalNoticePanel.js";
import { GeneralMessagingPanel } from "../features/messaging/GeneralMessagingPanel.js";
import { MessagingInboxPanel } from "../features/messaging/MessagingInboxPanel.js";
import {
  ActionInboxPanel,
  OrderReviewPanel,
} from "../features/orders/index.js";
import { LaboratorySettingsPanel } from "../features/settings/index.js";
import { MaintenancePanel } from "../features/settings/MaintenancePanel.js";
import {
  CatalogPanel,
  CatalogManagementPanel,
} from "../features/catalog/index.js";
import {
  AdminPanel,
  DelegationPanel,
  AccountStatePanel,
} from "../features/permissions/index.js";
import {
  ClinicRegistrationPanel,
  ClinicProfilePanel,
  ClinicReviewPanel,
  ClinicDirectoryPanel,
} from "../features/clinics/index.js";
import { AppShell } from "../shared/AppShell.js";
import { InstallPanel } from "../features/pwa/InstallPanel.js";
import {
  AuthenticationPanel,
  PermissionBoundary,
} from "../features/authentication/index.js";
const ClinicOrderForm = lazy(() =>
  import("../features/orders/ClinicOrderForm.js").then((module) => ({
    default: module.ClinicOrderForm,
  })),
);
const OrderTrackingPanel = lazy(() =>
  import("../features/orders/OrderTrackingPanel.js").then((module) => ({
    default: module.OrderTrackingPanel,
  })),
);
export function App() {
  const [similarSelection, setSimilarSelection] = useState<{
    accountId: string;
    number: string;
    sequence: number;
  } | null>(null);
  return (
    <AppShell navigation={[]}>
      <InstallPanel />
      <div className="welcome">
        <p className="eyebrow">Laboratori · Klinikat</p>
        <h1>Një hapësirë për çdo punë dentare.</h1>
        <p className="lead">
          Porositë, dorëzimet dhe bisedat në një vend të vetëm.
        </p>
        <AuthenticationPanel
          purgeSuspendedAccount={purgeSuspendedAccount}
          renderAuthenticated={(identity) => (
            <>
              {import.meta.env.VITE_DENTAL_LAB_MAINTENANCE_ENABLED ===
                "true" && (
                <MaintenancePanel
                  key={identity.account_id + "-maintenance"}
                  owner={identity.profile === "owner"}
                />
              )}
              {identity.profile !== "clinic" && (
                <ActionInboxPanel key={identity.account_id + "-action-inbox"} />
              )}
              {identity.profile !== "clinic" &&
                import.meta.env.VITE_DENTAL_LAB_LABORATORY_ORDER_ENABLED ===
                  "true" && (
                  <PermissionBoundary
                    identity={identity}
                    permission="orders.create_for_clinic"
                    allowClinic={false}
                  >
                    {() => (
                      <LaboratoryClinicOrderPanel
                        accountId={identity.account_id}
                        key={identity.account_id + "-laboratory-clinic-order"}
                        onInspectOrder={(number) =>
                          setSimilarSelection((previous) => ({
                            accountId: identity.account_id,
                            number,
                            sequence: (previous?.sequence ?? 0) + 1,
                          }))
                        }
                      />
                    )}
                  </PermissionBoundary>
                )}
              {import.meta.env.VITE_DENTAL_LAB_INTERNAL_NOTICES_ENABLED ===
                "true" &&
                (identity.profile === "owner" ||
                  identity.profile === "clinic" ||
                  import.meta.env.VITE_DENTAL_LAB_GENERAL_MESSAGING_ENABLED ===
                    "true" ||
                  import.meta.env.VITE_DENTAL_LAB_ORDER_MESSAGING_ENABLED ===
                    "true") && (
                  <PermissionBoundary
                    identity={identity}
                    permission="messaging.general.read"
                    alternatives={["messaging.order.read"]}
                    allowClinic
                  >
                    {(snapshot) => (
                      <InternalNoticePanel
                        accountId={identity.account_id}
                        key={identity.account_id + "-notices"}
                        clinic={identity.profile === "clinic"}
                        permissions={snapshot.permissions}
                      />
                    )}
                  </PermissionBoundary>
                )}
              {identity.profile !== "clinic" && (
                <PermissionBoundary
                  identity={identity}
                  permission="orders.read_details"
                  allowClinic={false}
                >
                  {(snapshot) => (
                    <OrderReviewPanel
                      key={identity.account_id + "-order-review"}
                      permissions={snapshot.permissions}
                    />
                  )}
                </PermissionBoundary>
              )}
              <PermissionBoundary
                identity={identity}
                permission="orders.read_logistics"
                allowClinic
              >
                {(snapshot) => (
                  <Suspense
                    fallback={<p role="status">Duke ngarkuar porositë…</p>}
                  >
                    <OrderTrackingPanel
                      key={
                        identity.account_id +
                        "-tracking-" +
                        (similarSelection?.accountId === identity.account_id
                          ? similarSelection.sequence
                          : "")
                      }
                      clinic={identity.profile === "clinic"}
                      accountId={identity.account_id}
                      onInspectOrder={(number) =>
                        setSimilarSelection((previous) => ({
                          accountId: identity.account_id,
                          number,
                          sequence: (previous?.sequence ?? 0) + 1,
                        }))
                      }
                      initialSearchNumber={
                        similarSelection?.accountId === identity.account_id
                          ? similarSelection.number
                          : ""
                      }
                      permissions={snapshot.permissions}
                      renderConversation={(orderId) => (
                        <GeneralMessagingPanel
                          accountId={identity.account_id}
                          key={orderId}
                          orderId={orderId}
                          clinic={identity.profile === "clinic"}
                          canReply={
                            identity.profile === "clinic" ||
                            snapshot.permissions.includes(
                              "messaging.order.reply",
                            )
                          }
                        />
                      )}
                    />
                  </Suspense>
                )}
              </PermissionBoundary>
              {identity.profile === "clinic" && (
                <Suspense
                  fallback={<p role="status">Duke ngarkuar formularin…</p>}
                >
                  <ClinicOrderForm
                    accountId={identity.account_id}
                    key={identity.account_id + "-order-form"}
                    onInspectOrder={(number) =>
                      setSimilarSelection((previous) => ({
                        accountId: identity.account_id,
                        number,
                        sequence: (previous?.sequence ?? 0) + 1,
                      }))
                    }
                  />
                </Suspense>
              )}
              {identity.profile !== "clinic" &&
                import.meta.env.VITE_DENTAL_LAB_GENERAL_MESSAGING_ENABLED ===
                  "true" && (
                  <PermissionBoundary
                    identity={identity}
                    permission="messaging.general.read"
                    alternatives={
                      import.meta.env
                        .VITE_DENTAL_LAB_ORDER_MESSAGING_ENABLED === "true"
                        ? ["messaging.order.read"]
                        : []
                    }
                    allowClinic={false}
                  >
                    {(snapshot) => (
                      <MessagingInboxPanel
                        accountId={identity.account_id}
                        key={identity.account_id + "-inbox"}
                        permissions={snapshot.permissions}
                      />
                    )}
                  </PermissionBoundary>
                )}
              {import.meta.env.VITE_DENTAL_LAB_GENERAL_MESSAGING_ENABLED ===
                "true" && (
                <PermissionBoundary
                  identity={identity}
                  permission="messaging.general.read"
                  allowClinic
                >
                  {(snapshot) => (
                    <GeneralMessagingPanel
                      accountId={identity.account_id}
                      key={identity.account_id + "-general"}
                      clinic={identity.profile === "clinic"}
                      canReply={
                        identity.profile === "clinic" ||
                        snapshot.permissions.includes("messaging.general.reply")
                      }
                    />
                  )}
                </PermissionBoundary>
              )}
              <LaboratorySettingsPanel
                key={identity.account_id + "-lab-info"}
              />
              <PermissionBoundary
                identity={identity}
                permission="settings.manage"
                allowClinic={false}
              >
                <LaboratorySettingsPanel
                  manage
                  key={identity.account_id + "-lab-settings"}
                />
              </PermissionBoundary>
              <PermissionBoundary
                identity={identity}
                permission="catalog.manage"
                allowClinic={false}
              >
                <CatalogManagementPanel
                  owner={identity.profile === "owner"}
                  key={identity.account_id + "-catalog-management"}
                />
              </PermissionBoundary>
              <PermissionBoundary
                identity={identity}
                permission="catalog.manage"
                allowCatalogReader
                allowClinic
              >
                <CatalogPanel key={identity.account_id + "-catalog"} />
              </PermissionBoundary>
              {identity.profile === "owner" &&
                import.meta.env.VITE_DENTAL_LAB_EMAIL_QUEUE_READ_ENABLED ===
                  "true" && (
                  <PermissionBoundary identity={identity} allowClinic={false}>
                    <EmailQueuePanel
                      key={identity.account_id + "-email-queue"}
                      accountId={identity.account_id}
                    />
                  </PermissionBoundary>
                )}
              {identity.profile === "owner" &&
                import.meta.env.VITE_DENTAL_LAB_AUDIT_READ_ENABLED ===
                  "true" && (
                  <PermissionBoundary identity={identity} allowClinic={false}>
                    <AuditLogPanel key={identity.account_id + "-audit"} />
                  </PermissionBoundary>
                )}
              {identity.profile === "owner" && (
                <PermissionBoundary identity={identity} allowClinic={false}>
                  <AdminPanel key={identity.account_id + "-admins"} />
                </PermissionBoundary>
              )}
              <PermissionBoundary identity={identity}>
                {identity.profile === "clinic" ? (
                  <ClinicProfilePanel key={identity.account_id} />
                ) : (
                  <>
                    <ClinicReviewPanel key={identity.account_id} />
                    <ClinicDirectoryPanel
                      key={identity.account_id + "-directory"}
                    />
                  </>
                )}
                {identity.profile !== "clinic" && (
                  <AccountStatePanel
                    type="clinic"
                    key={identity.account_id + "-clinic-state"}
                  />
                )}
              </PermissionBoundary>
              {(identity.profile === "owner" ||
                identity.profile === "admin") && (
                <PermissionBoundary
                  identity={identity}
                  permission="employees.manage_permissions"
                  allowClinic={false}
                >
                  <DelegationPanel
                    key={identity.account_id}
                    owner={identity.profile === "owner"}
                  />
                </PermissionBoundary>
              )}
              {(identity.profile === "owner" ||
                identity.profile === "admin") && (
                <PermissionBoundary
                  identity={identity}
                  permission="employees.suspend"
                  allowClinic={false}
                >
                  <AccountStatePanel
                    type="employee"
                    key={identity.account_id + "-employee-state"}
                  />
                </PermissionBoundary>
              )}
            </>
          )}
        />
        <ClinicRegistrationPanel />
      </div>
    </AppShell>
  );
}
