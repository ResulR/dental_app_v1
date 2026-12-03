import { registerReadinessRoute } from "./readiness.js";
import { createMaintenanceStateRepository } from "../modules/settings/maintenance-state.repository.js";
import { registerMaintenanceRoutes } from "../modules/settings/maintenance.routes.js";
import { draftSyncEnabled } from "./draft-sync-config.js";
import {
  createDraftSyncService,
  registerDraftSyncRoutes,
  assertDraftSyncReady,
} from "../modules/drafts/index.js";
import { auditReadEnabled } from "./audit-read-config.js";
import { emailQueueReadEnabled } from "./email-queue-read-config.js";
import { emailQueueRetryEnabled } from "./email-queue-retry-config.js";
import { createDormantDeliveryRepository } from "../modules/notifications/dormant-delivery.repository.js";
import { registerEmailQueueRetryRoutes } from "../modules/notifications/email-queue-retry.routes.js";
import { emailRecipientsEnabled } from "./email-recipients-config.js";
import {
  createEmailQueueReadService,
  createEmailRecipientsService,
  assertEmailRecipientsReady,
  registerEmailRecipientsRoutes,
  assertEmailQueueReadReady,
  registerEmailQueueReadRoutes,
} from "../modules/notifications/index.js";
import { internalNoticesEnabled } from "./internal-notices-config.js";
import {
  createInternalNoticeService,
  registerInternalNoticeRoutes,
  assertInternalNoticeReady,
} from "../modules/notifications/index.js";
import { generalMessagingEnabled } from "./general-messaging-config.js";
import { orderMessagingEnabled } from "./order-messaging-config.js";
import {
  createGeneralMessagingService,
  createOrderMessagingService,
  createMessagingInboxService,
  registerMessagingInboxRoutes,
  createMessageSubmissionService,
  registerGeneralMessagingRoutes,
  registerOrderMessagingRoutes,
  assertGeneralMessagingReady,
} from "../modules/messaging/index.js";
import {
  createAuditReadService,
  registerAuditReadRoutes,
  assertAuditReadReady,
} from "../modules/audit/index.js";
import { deliveryBatchEnabled } from "./delivery-batch-config.js";
import {
  createDeliveryBatchService,
  registerDeliveryBatchRoutes,
  assertDeliveryBatchReady,
} from "../modules/orders/index.js";
import { deliveryPriorityEnabled } from "./delivery-priority-config.js";
import {
  createDeliveryPriorityService,
  registerDeliveryPriorityRoutes,
  assertDeliveryPriorityReady,
} from "../modules/orders/index.js";
import { deliveryPlanEnabled } from "./delivery-plan-config.js";
import {
  createDeliveryPlanService,
  registerDeliveryPlanRoutes,
  assertDeliveryPlanReady,
} from "../modules/orders/index.js";
import { actionInboxEnabled } from "./action-inbox-config.js";
import {
  createActionInboxService,
  registerActionInboxRoutes,
} from "../modules/orders/index.js";
import { laboratoryLinkedEnabled } from "./laboratory-linked-config.js";
import { laboratoryOrderEnabled } from "./laboratory-order-config.js";
import {
  createLaboratoryLinkedWorkService,
  registerLaboratoryLinkedWorkRoutes,
  assertLaboratoryLinkedReady,
  assertLaboratoryOrderReady,
} from "../modules/linked-works/index.js";
import { retouchEnabled } from "./retouch-config.js";
import {
  createRetouchService,
  createLinkedWorkTrackingService,
  registerLinkedWorkTrackingRoutes,
  registerRetouchRoutes,
  assertRetouchReady,
} from "../modules/linked-works/index.js";
import { orderModificationEnabled } from "./order-modification-config.js";
import {
  createOrderModificationService,
  registerOrderModificationRoutes,
} from "../modules/orders/index.js";
import { orderEditEnabled } from "./order-edit-config.js";
import {
  createOrderEditService,
  registerOrderEditRoutes,
  assertOrderEditReady,
} from "../modules/orders/index.js";
import { orderRequestEnabled } from "./order-request-config.js";
import {
  createCancellationRequestService,
  registerCancellationRequestRoutes,
  assertCancellationRequestReady,
} from "../modules/orders/index.js";
import { orderLifecycleEnabled } from "./order-lifecycle-config.js";
import {
  createOrderLifecycleService,
  registerOrderLifecycleRoutes,
  assertOrderLifecycleReady,
} from "../modules/orders/index.js";
import { orderTrackingEnabled } from "./order-tracking-config.js";
import {
  createOrderTrackingService,
  registerOrderTrackingRoutes,
} from "../modules/orders/index.js";
import {
  createOrderReviewService,
  registerOrderReviewRoutes,
} from "../modules/orders/index.js";
import { orderDecisionEnabled } from "./order-decision-config.js";
import {
  assertOrderDecisionReady,
  createOrderDecisionService,
  registerOrderDecisionRoutes,
} from "../modules/orders/index.js";
import { orderSubmissionEnabled } from "./order-submission-config.js";
import {
  assertOrderSubmissionReady,
  createOrderSubmissionService,
  registerOrderSubmissionRoutes,
} from "../modules/orders/index.js";
import { orderPreflightEnabled } from "./order-preflight-config.js";
import {
  createOrderPreflightService,
  registerOrderPreflightRoutes,
  createOrderSimilarityService,
  registerOrderSimilarityRoutes,
} from "../modules/orders/index.js";
import { laboratorySettingsEnabled } from "./laboratory-settings-config.js";
import {
  assertLaboratorySettingsReady,
  createLaboratorySettingsService,
  registerLaboratorySettingsRoutes,
} from "../modules/settings/index.js";
import { catalogManagementEnabled } from "./catalog-management-config.js";
import {
  assertCatalogManagementReady,
  createCatalogManagementService,
  registerCatalogManagementRoutes,
} from "../modules/catalog/index.js";
import { catalogEnabled } from "./catalog-config.js";
import {
  assertCatalogStorageReady,
  createCatalogService,
  registerCatalogRoutes,
} from "../modules/catalog/index.js";
import { adminManagementEnabled } from "./admin-management-config.js";
import {
  assertAdminStorageReady,
  createAdminRuntimeService,
  registerAdminRoutes,
} from "../modules/identity/index.js";
import { accountStateEnabled } from "./account-state-config.js";
import { delegationEnabled } from "./delegation-config.js";
import {
  assertDelegationStorageReady,
  createDelegationRuntimeService,
  registerDelegationRoutes,
} from "../modules/permissions/index.js";
import { createCurrentPermissionsRepository } from "../modules/permissions/index.js";
import { clinicManagementEnabled } from "./clinic-management-config.js";
import {
  registerClinicManagementRoutes,
  assertClinicManagementStorageReady,
} from "../modules/clinics/index.js";
import { registrationEnabled } from "./registration-config.js";
import {
  assertRegistrationStorageReady,
  createRegistrationTermsRepository,
  createClinicRegistrationRepository,
  createClinicRegistrationService,
  registerClinicRegistrationRoutes,
} from "../modules/clinics/index.js";
import type { Express } from "express";
import { createApplicationDatabase } from "../shared/database.js";
import { readAuthConfig } from "./auth-config.js";
import {
  assertAccountStateStorageReady,
  createAccountStateRuntimeService,
  registerAccountStateRoutes,
  readSessionCookie,
  mutationOriginAllowed,
  assertAuthStorageReady,
  createAuthenticationService,
  createIdentityRepository,
  createPersistentLoginLimiter,
  createSessionRepository,
  createSessionService,
  registerAuthenticationRoutes,
} from "../modules/identity/index.js";

export async function createRuntime(env: NodeJS.ProcessEnv) {
  const enableMaintenance = env.DENTAL_LAB_MAINTENANCE_ENABLED === "true";
  if (enableMaintenance && env.DENTAL_LAB_AUTH_ENABLED !== "true")
    throw new Error("INVALID_MAINTENANCE_CONFIG");
  const enableDraftSync = draftSyncEnabled(env);
  const enableInternalNotices = internalNoticesEnabled(env);
  const enableGeneralMessaging = generalMessagingEnabled(env);
  const enableOrderMessaging = orderMessagingEnabled(env);
  const enableAuditRead = auditReadEnabled(env);
  const enableEmailQueueRead = emailQueueReadEnabled(env);
  const enableEmailQueueRetry = emailQueueRetryEnabled(env);
  const enableEmailRecipients = emailRecipientsEnabled(env);
  const enableDeliveryBatch = deliveryBatchEnabled(env);
  const enableDeliveryPriority = deliveryPriorityEnabled(env);
  const enableDeliveryPlan = deliveryPlanEnabled(env);
  const enableActionInbox = actionInboxEnabled(env);
  const enableLaboratoryLinked = laboratoryLinkedEnabled(env);
  const enableLaboratoryOrder = laboratoryOrderEnabled(env);
  const enableRetouch = retouchEnabled(env);
  const enableOrderModification = orderModificationEnabled(env);
  const enableOrderEdit = orderEditEnabled(env);
  const enableOrderRequest = orderRequestEnabled(env);
  const enableOrderLifecycle = orderLifecycleEnabled(env);
  const enableOrderTracking = orderTrackingEnabled(env);
  const enableOrderDecision = orderDecisionEnabled(env);
  const enableOrderSubmission = orderSubmissionEnabled(env);
  const enableOrderPreflight = orderPreflightEnabled(env);
  const enableLaboratorySettings = laboratorySettingsEnabled(env);
  const enableCatalogManagement = catalogManagementEnabled(env);
  const enableCatalog = catalogEnabled(env);
  const enableAdminManagement = adminManagementEnabled(env);
  const enableAccountState = accountStateEnabled(env);
  const enableDelegation = delegationEnabled(env);
  const enableClinicManagement = clinicManagementEnabled(env);
  const enableRegistration = registrationEnabled(env);
  const config = readAuthConfig(env);
  if (!config) return { registerRoutes: undefined, close: async () => {} };
  const database = createApplicationDatabase(env);
  try {
    // Fail startup, without creating/migrating anything, if required objects or
    // read privileges are absent. Every checkout also enforces runtime identity.
    await assertAuthStorageReady(database);
    if (enableMaintenance) {
      const ready = await database.query(
        "SELECT has_table_privilege(current_user,'public.maintenance_state','SELECT') AND has_column_privilege(current_user,'public.maintenance_state','active','UPDATE') AND has_table_privilege(current_user,'public.maintenance_events','INSERT') AS ready",
      );
      if (ready.rows[0]?.ready !== true)
        throw new Error("MAINTENANCE_STORAGE_UNAVAILABLE");
    }
    if (enableDraftSync) await assertDraftSyncReady(database);
    if (enableInternalNotices) await assertInternalNoticeReady(database);
    if (enableGeneralMessaging || enableOrderMessaging)
      await assertGeneralMessagingReady(database);
    if (enableAuditRead) await assertAuditReadReady(database);
    if (enableEmailQueueRead) await assertEmailQueueReadReady(database);
    if (enableEmailRecipients) await assertEmailRecipientsReady(database);
    if (enableDeliveryPriority) await assertDeliveryPriorityReady(database);
    if (enableDeliveryPlan) await assertDeliveryPlanReady(database);
    if (enableLaboratorySettings) await assertLaboratorySettingsReady(database);
    if (enableCatalogManagement) await assertCatalogManagementReady(database);
    if (enableCatalog) await assertCatalogStorageReady(database);
    if (enableOrderSubmission) await assertOrderSubmissionReady(database);
    if (enableOrderDecision) await assertOrderDecisionReady(database);
    if (enableOrderLifecycle) await assertOrderLifecycleReady(database);
    if (enableDeliveryBatch) await assertDeliveryBatchReady(database);
    if (enableOrderRequest) await assertCancellationRequestReady(database);
    if (enableOrderEdit) await assertOrderEditReady(database);
    if (enableRetouch) await assertRetouchReady(database);
    if (enableLaboratoryOrder) await assertLaboratoryOrderReady(database);
    if (enableLaboratoryLinked) await assertLaboratoryLinkedReady(database);
    if (enableAdminManagement) await assertAdminStorageReady(database);
    if (enableAccountState) await assertAccountStateStorageReady(database);
    if (enableDelegation) await assertDelegationStorageReady(database);
    if (enableClinicManagement)
      await assertClinicManagementStorageReady(database);
    const repository = createIdentityRepository(database);
    const limiter = createPersistentLoginLimiter(database, config.loginLimit);
    const authentication = createAuthenticationService({
      findCredential: repository.findCredential,
      admit: limiter.consume,
    });
    const sessions = createSessionService(
      createSessionRepository(database),
      config.session,
    );
    let registration:
      ReturnType<typeof createClinicRegistrationService> | undefined;
    const terms = createRegistrationTermsRepository(database);
    if (enableRegistration) {
      await assertRegistrationStorageReady(database);
      const store = createClinicRegistrationRepository(
        database,
        enableInternalNotices,
      );
      registration = createClinicRegistrationService({
        currentTermsVersion: async () => (await terms.current())?.version_id,
        ownerInitialized: store.ownerInitialized,
        registerAtomic: store.registerAtomic,
        // Explicitly shares the existing account/network budget with login.
        // A second endpoint must not create a way around the persistent limiter.
        admit: limiter.consume,
      });
    }
    return {
      registerRoutes: (app: Express) => {
        registerReadinessRoute(app, database);
        if (enableMaintenance)
          registerMaintenanceRoutes(app, {
            repository: createMaintenanceStateRepository(database),
            sessions,
            origin: config.origin,
          });
        registerAuthenticationRoutes(app, {
          currentPermissions:
            createCurrentPermissionsRepository(database).current,
          authentication,
          sessions,
          origin: config.origin,
        });
        if (enableInternalNotices)
          registerInternalNoticeRoutes(app, {
            notices: createInternalNoticeService(database),
            sessions,
            origin: config.origin,
          });
        if (enableGeneralMessaging)
          registerGeneralMessagingRoutes(app, {
            reader: createGeneralMessagingService(database),
            sender: createMessageSubmissionService(
              database,
              undefined,
              true,
              enableInternalNotices,
            ),
            sessions,
            origin: config.origin,
          });
        if (enableGeneralMessaging)
          registerMessagingInboxRoutes(app, {
            inbox: createMessagingInboxService(database, enableOrderMessaging),
            sessions,
            origin: config.origin,
          });
        if (enableOrderMessaging)
          registerOrderMessagingRoutes(app, {
            reader: createOrderMessagingService(database),
            sender: createMessageSubmissionService(
              database,
              undefined,
              "order",
              enableInternalNotices,
            ),
            sessions,
            origin: config.origin,
          });
        if (enableDeliveryPriority)
          registerDeliveryPriorityRoutes(app, {
            service: createDeliveryPriorityService(database),
            sessions,
            origin: config.origin,
          });
        if (enableDeliveryPlan)
          registerDeliveryPlanRoutes(app, {
            service: createDeliveryPlanService(database),
            sessions,
            origin: config.origin,
          });
        if (enableLaboratorySettings)
          registerLaboratorySettingsRoutes(app, {
            service: createLaboratorySettingsService(database),
            sessions,
            origin: config.origin,
          });
        if (enableRetouch || enableLaboratoryLinked)
          registerLinkedWorkTrackingRoutes(app, {
            service: createLinkedWorkTrackingService(database),
            sessions,
            origin: config.origin,
          });
        if (enableActionInbox)
          registerActionInboxRoutes(app, {
            service: createActionInboxService(database),
            sessions,
            origin: config.origin,
          });
        if (enableLaboratoryLinked || enableLaboratoryOrder)
          registerLaboratoryLinkedWorkRoutes(app, {
            service: createLaboratoryLinkedWorkService(
              database,
              enableInternalNotices,
            ),
            sessions,
            origin: config.origin,
            linked: enableLaboratoryLinked,
            standalone: enableLaboratoryOrder,
          });
        if (enableRetouch)
          registerRetouchRoutes(app, {
            service: createRetouchService(
              database,
              undefined,
              enableInternalNotices,
            ),
            sessions,
            origin: config.origin,
          });
        if (enableOrderModification)
          registerOrderModificationRoutes(app, {
            service: createOrderModificationService(
              database,
              enableInternalNotices,
            ),
            sessions,
            origin: config.origin,
          });
        if (enableOrderEdit)
          registerOrderEditRoutes(app, {
            service: createOrderEditService(database, enableInternalNotices),
            sessions,
            origin: config.origin,
          });
        if (enableOrderRequest)
          registerCancellationRequestRoutes(app, {
            service: createCancellationRequestService(
              database,
              enableInternalNotices,
            ),
            sessions,
            origin: config.origin,
          });
        if (enableEmailRecipients)
          registerEmailRecipientsRoutes(app, {
            repository: createEmailRecipientsService(database),
            sessions,
            origin: config.origin,
          });
        if (enableEmailQueueRead)
          registerEmailQueueReadRoutes(app, {
            reader: createEmailQueueReadService(database),
            sessions,
            origin: config.origin,
          });
        if (enableEmailQueueRetry)
          registerEmailQueueRetryRoutes(app, {
            retry: createDormantDeliveryRepository(database),
            sessions,
            origin: config.origin,
          });
        if (enableAuditRead)
          registerAuditReadRoutes(app, {
            reader: createAuditReadService(database),
            sessions,
            origin: config.origin,
          });
        if (enableDeliveryBatch)
          registerDeliveryBatchRoutes(app, {
            service: createDeliveryBatchService(database),
            sessions,
            origin: config.origin,
          });
        if (enableOrderLifecycle)
          registerOrderLifecycleRoutes(app, {
            service: createOrderLifecycleService(
              database,
              enableInternalNotices,
            ),
            sessions,
            origin: config.origin,
          });
        if (enableOrderTracking)
          registerOrderTrackingRoutes(app, {
            service: createOrderTrackingService(database),
            sessions,
            origin: config.origin,
          });
        if (enableOrderDecision)
          registerOrderReviewRoutes(app, {
            service: createOrderReviewService(database),
            sessions,
          });
        if (enableOrderDecision)
          registerOrderDecisionRoutes(app, {
            service: createOrderDecisionService(database),
            sessions,
            origin: config.origin,
          });
        if (enableDraftSync)
          registerDraftSyncRoutes(app, {
            service: createDraftSyncService(database),
            sessions,
            origin: config.origin,
          });
        if (enableOrderSubmission)
          registerOrderSubmissionRoutes(app, {
            service: createOrderSubmissionService(
              database,
              undefined,
              enableInternalNotices,
            ),
            sessions,
            origin: config.origin,
          });
        if (enableOrderPreflight) {
          registerOrderPreflightRoutes(app, {
            service: createOrderPreflightService(database),
            sessions,
            origin: config.origin,
          });
          registerOrderSimilarityRoutes(app, {
            service: createOrderSimilarityService(database),
            sessions,
            origin: config.origin,
          });
        }
        if (enableCatalogManagement)
          registerCatalogManagementRoutes(app, {
            service: createCatalogManagementService(database),
            sessions,
            origin: config.origin,
          });
        if (enableCatalog)
          registerCatalogRoutes(app, {
            service: createCatalogService(database),
            authenticate: async (cookie) => {
              const token = readSessionCookie(cookie);
              return token ? sessions.authenticate(token) : null;
            },
          });
        if (enableAdminManagement)
          registerAdminRoutes(app, {
            service: createAdminRuntimeService(database),
            sessions,
            origin: config.origin,
          });
        if (enableAccountState)
          registerAccountStateRoutes(app, {
            service: createAccountStateRuntimeService(database),
            sessions,
            origin: config.origin,
          });
        if (enableDelegation)
          registerDelegationRoutes(app, {
            service: createDelegationRuntimeService(database),
            authenticate: async (cookie) => {
              const token = readSessionCookie(cookie);
              return token ? sessions.authenticate(token) : null;
            },
            originAllowed: (origin) =>
              mutationOriginAllowed(origin, config.origin),
          });
        if (enableClinicManagement)
          registerClinicManagementRoutes(app, {
            sessions,
            database,
            origin: config.origin,
          });
        if (registration)
          registerClinicRegistrationRoutes(app, {
            registration,
            terms: terms.current,
            origin: config.origin,
          });
      },
      close: () => database.close(),
    };
  } catch (error) {
    await database.close();
    throw error;
  }
}
