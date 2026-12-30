# Disposable local account only. No background worker or delivery.
ActionMailer::Base.perform_deliveries = false
ActiveJob::Base.queue_adapter = :test
account = Account.create!(name: 'Juniper Supply')
owner = User.new(name: 'Store Owner', email: 'owner@example.com', password: SecureRandom.hex(16) + 'Q8a!')
owner.skip_confirmation!
owner.save!
AccountUser.create!(account: account, user: owner, role: :administrator)
agent = User.new(name: 'Robin Lee', email: 'robin@example.com', password: ENV.fetch('DEMO_PASSWORD'))
agent.skip_confirmation!
agent.save!
AccountUser.create!(account: account, user: agent, role: :agent)
channel = Channel::Api.create!(account: account)
inbox = Inbox.create!(account: account, channel: channel, name: 'Orders')
InboxMember.find_or_create_by!(inbox: inbox, user: agent)
customers = ['Alex Stone', 'Mina Chen', 'Sam Hill'].map do |name|
  contact = Contact.create!(name: name, account: account)
  link = ContactInbox.create!(contact: contact, inbox: inbox, source_id: SecureRandom.uuid)
  chat = Conversation.create!(account: account, contact: contact, inbox: inbox, contact_inbox: link)
  chat.messages.create!(message_type: :incoming, content: 'Could you check my orders?', account: account, inbox: inbox, sender: contact)
  { id: chat.reload.display_id, contact: contact.id }
end
::Redis::Alfred.delete(::Redis::Alfred::CHATWOOT_INSTALLATION_ONBOARDING)
puts "CW_RESULT=" + { account: account.id, agent: agent.id, email: agent.email, admin: owner.reload.access_token.token, token: agent.reload.access_token.token, customers: customers }.to_json
